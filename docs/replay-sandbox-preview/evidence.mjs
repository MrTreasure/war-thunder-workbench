import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [directory,session,packetFile,geometryFile,secondaryGeometryFile] = process.argv.slice(2);
assert(/^[a-f0-9]{16}$/.test(session));
const input = resolve(directory,'inputs',session);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const trackBytes = await readFile(resolve(input,'named.json'));
const recording = JSON.parse(trackBytes);
const packets = await readFile(packetFile,'utf8');
const geometryBytes = await readFile(geometryFile);
const geometry = JSON.parse(geometryBytes);
const areas = Object.entries(geometry.areas).flatMap(([name,area]) => {
  const point = /^dom_capture_area_0([123])_(?:arcade|hardcore)$/.exec(name);
  if (!point || area.type !== 'Cylinder') return [];
  return [{point:'ABC'[Number(point[1])-1],matrix:area.tm}];
});
assert.equal(new Set(areas.map(({point})=>point)).size,3);
if (secondaryGeometryFile) {
  const secondary = JSON.parse(await readFile(secondaryGeometryFile,'utf8'));
  for (const {point,matrix} of areas) {
    assert.deepEqual(secondary.areas[`dom_capture_area_0${'ABC'.indexOf(point)+1}_hardcore`]?.tm,matrix);
  }
}

const tracks = recording.tracks.map(track=>({...track,uid:Number(/^u(\d+)_/.exec(track.key)?.[1])}));
function matchAt(time, predicate) {
  const list = tracks.filter(track=>predicate(track) && track.points[0].Time <= time && time <= (track.end ?? track.points.at(-1).Time));
  return list.length === 1 ? list[0] : null;
}

function exactPoint(track, time) {
  let low = 0, high = track?.points.length ?? 0;
  while (low < high) {
    const middle = (low+high) >>> 1;
    if (track.points[middle].Time < time) low = middle+1;
    else high = middle;
  }
  const after = track?.points[low], before = track?.points[low-1];
  if (after?.Time === time) return after;
  if (!after || !before || after.Time-before.Time > 160) return null;
  const fraction = (time-before.Time)/(after.Time-before.Time);
  return {X:before.X+(after.X-before.X)*fraction,Z:before.Z+(after.Z-before.Z)*fraction};
}

function contains(matrix, point) {
  const [[xx,,xz],,[zx,,zz],[originX,,originZ]] = matrix;
  const dx = point.X-originX, dz = point.Z-originZ, det = xx*zz-zx*xz;
  return det !== 0 && Math.hypot((zz*dx-zx*dz)/det,(xx*dz-xz*dx)/det) <= 1;
}

const contacts = new Map(), captures = new Map();
let matchedCaptureAwards = 0, totalCaptureAwards = 0, totalContactPackets = 0;
for (const line of packets.split('\n')) {
  const packet = /^(f037|f078) (\d+) 0 ([a-f0-9]+)(?: |$)/.exec(line);
  if (!packet) continue;
  const [,type,stamp,hex] = packet, time = Number(stamp), body = Buffer.from(hex,'hex');
  assert(time <= recording.duration);
  if (type === 'f037') {
    totalContactPackets++;
    if (body.length !== 8 || !body.subarray(0,3).equals(Buffer.from([7,0,6])) || body[7] !== 0x6c) continue;
    const first = matchAt(time,track=>track.uid === (body.readUInt16LE(3)&0x7ff));
    const second = matchAt(time,track=>track.uid === (body.readUInt16LE(5)&0x7ff));
    if (!first || !second || recording.teams[first.slot] === recording.teams[second.slot]) continue;
    const pair = [first.key,second.key].sort();
    contacts.set(`${time}/${pair.join('/')}`,{time,pair});
    continue;
  }
  const length = body[7];
  if (body.length < 8+length || body[1] !== 0 || body[2] !== 0x3e) continue;
  const award = body.subarray(8,8+length).toString('ascii');
  if (award !== 'hidden_base_capturer' && award !== 'global_base_capturer') continue;
  totalCaptureAwards++;
  const player = body.readUInt32LE(3), team = recording.teams[player];
  const ground = matchAt(time,track=>!track.air && track.slot === player);
  const position = exactPoint(ground,time);
  const matching = position ? areas.filter(({matrix})=>contains(matrix,position)) : [];
  if (matching.length !== 1 || ![1,2].includes(team)) continue;
  matchedCaptureAwards++;
  const point = matching[0].point, key = `${time}/${point}`;
  assert(!captures.has(key) || captures.get(key).team === team, 'Conflicting simultaneous capture awards');
  captures.set(key,{time,point,team});
}
assert(totalContactPackets > 100 && contacts.size > 100);
assert(totalCaptureAwards > 0 && matchedCaptureAwards === totalCaptureAwards && captures.size > 0);
await writeFile(resolve(input,'events.json'),JSON.stringify({
  sourceSha256:sha256(trackBytes),geometrySha256:sha256(geometryBytes),
  totalCaptureAwards,matchedCaptureAwards,totalContactPackets,
  contacts:[...contacts.values()],captures:[...captures.values()],
})+'\n',{mode:0o600});
console.log(JSON.stringify({session,totalContactPackets,contacts:contacts.size,totalCaptureAwards,matchedCaptureAwards,captures:[...captures.values()]}));
