import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const sourceFields = {score:'score',airKills:'kills',groundKills:'groundKills',assists:'assists',captures:'captureZone',deaths:'deaths'};
const room = process.argv[2];
assert(room, 'Pass the private directory containing named.json and footer.private');
const [namedBytes, footerBytes] = await Promise.all(['named.json','footer.private'].map(name => readFile(resolve(room,name))));
const named = JSON.parse(namedBytes);
const footer = JSON.parse(footerBytes);
assert(named.hasResults && footer.status === 'success' && Math.floor(footer.timePlayed * 1000) === named.duration);
const sourceRows = Object.values(footer.player);
assert.equal(sourceRows.length,Object.keys(named.teams).length);
const used = new Set();
const rows = Object.fromEntries(Object.entries(named.teams).map(([slot,team]) => {
  const matches = sourceRows.filter(player => player.name === named.names[slot] && player.team === team);
  assert(matches.length === 1 && !used.has(matches[0]), 'Cannot uniquely bind final ranking to replay roster');
  const player = matches[0];
  used.add(player);
  const stats = Object.fromEntries(Object.entries(sourceFields).map(([field,source]) => {
    assert(Number.isSafeInteger(player[source]) && player[source] >= 0,'Invalid final ranking metric');
    return [field,player[source]];
  }));
  return [slot,stats];
}));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
await writeFile(resolve(room,'finish.json'),JSON.stringify({tracksSha256:hash(namedBytes),footerSha256:hash(footerBytes),rows})+'\n',{mode:0o600});
