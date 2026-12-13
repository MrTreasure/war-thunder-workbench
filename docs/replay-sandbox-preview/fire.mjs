import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [room,packetFile] = process.argv.slice(2);
assert(room && packetFile,'Pass the replay input directory and private ECS-resolved MPI scan');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const source = await readFile(resolve(room,'named.json'));
const packets = await readFile(packetFile);
const replay = JSON.parse(source);
const shots = new Map();
const counts = {singleShot:0,shellStates:0,scoutResults:0};
for (const line of packets.toString('utf8').trim().split('\n')) {
  const [type,stamp,,size,body,,,entity] = line.split(' ');
  if (type === 'f11a') counts.shellStates++;
  if (type === 'f0f6') counts.scoutResults++;
  if (type !== 'f0b1') continue;
  counts.singleShot++;
  if (size !== '8' || !/^06000e000[01]004900$/.test(body) || !entity?.includes('+player_unit')) continue;
  const [,uid] = entity.split(':');
  if (!/^[1-9]\d*$/.test(uid)) continue;
  const time = Number(stamp);
  assert(Number.isSafeInteger(time) && time >= 0 && time <= replay.duration);
  const active = replay.tracks.filter(track => !track.air && track.key.startsWith(`u${uid}_`) && track.points[0].Time <= time && time <= (track.end ?? track.points.at(-1).Time));
  if (active.length !== 1) continue;
  const [{key}] = active;
  shots.set(`${time}/${key}`,{time,track:key});
}
const events = [...shots.values()].sort((first,second)=>first.time-second.time);
const confirmedKillPairs = replay.kills.filter(kill=>events.some(shot=>shot.track===kill.from&&kill.time>=shot.time&&kill.time-shot.time<=200)).length;
assert(events.length >= 10 && confirmedKillPairs >= 8,'Unverified single-shot linkage');
await writeFile(resolve(room,'fire.json'),JSON.stringify({tracksSha256:sha256(source),mpiSha256:sha256(packets),counts,confirmedKillPairs,shots:events})+'\n',{mode:0o600});
