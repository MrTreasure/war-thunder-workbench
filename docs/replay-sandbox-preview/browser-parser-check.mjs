import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { completeReplayNicknameReview, contentHash, decodeOriginalReplay, loadOriginalReplay, replayNicknameBatch } from './browser-parser.mjs';
import { matchOfficialReplay } from './browser-replay-view.mjs';
import { verifyMatches } from './model.mjs';

const root = resolve('artifacts/private-replay-sandbox');
const release = process.env.WT_REPLAY_BROWSER_RELEASE_DIR;
const releaseFiles = release ? await readdir(release) : [];
const artifact = prefix => resolve(release, releaseFiles.find(name=>name.startsWith(prefix)));
const runtime = release ? artifact('replay-runtime.') : resolve(execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim(), 'lib/wasm/wasm_exec.js');
await import(pathToFileURL(runtime).href);
const module = await WebAssembly.compile(await readFile(release ? artifact('replay-decoder.') : resolve(root, 'browser-check/parser.wasm')));
const catalogue = release ? (await import(pathToFileURL(artifact('replay-catalog.')).href)).default : null;
const dictionary = new Uint8Array(await readFile(resolve(root, 'source/wrpl-inspector/data/ecshashes.json')));
const evidence = await readFile(resolve(root, 'replay-source-sha256.txt'), 'utf8');
const review = JSON.parse(await readFile(resolve(root, 'nickname-review.json'), 'utf8'));
const fixtures = [];
if (process.argv.includes('--local-parts')) {
  globalThis.fetch = async (value) => {
    const url = new URL(value);
    const file = /^\/([a-f0-9]{16})\/(\d{4}\.wrpl)$/u.exec(url.pathname);
    assert(url.hostname === 'wt-replays-cdnnow.cdn.gaijin.net' && file);
    return new Response(await readFile(resolve(root, 'browser-check/parts', file[1], file[2])));
  };
}
for (const line of evidence.split('\n')) {
  const room = /^https:\/\/warthunder\.com\/en\/tournament\/replay\/(\d+)$/u.exec(line);
  if (room) fixtures.push({ session: BigInt(room[1]).toString(16).padStart(16, '0'), hashes: [] });
  const part = /^([a-f0-9]{64}) {2}(\d{4})\.wrpl$/u.exec(line);
  if (part) {
    assert.equal(Number(part[2]), fixtures.at(-1).hashes.length);
    fixtures.at(-1).hashes.push(part[1]);
  }
}
assert.equal(fixtures.length, 2);
const verifiedKill = (event) => ({ from: event.from || null, to: event.to || null, time: event.time,
  killer: event.killer, victim: event.victim, weapon: event.weapon || null, model: event.model || null, targetModel: event.targetModel || null });
const verifiedTrack = (track) => ({ key: track.key, air: track.air, end: track.end ?? null, model: track.model, slot: track.slot,
  points: track.points.map(({ Time, X, Z }) => [Time, X, Z]) });
for (const fixture of process.argv.includes('--one') ? [fixtures[0]] : fixtures) {
  const start = performance.now();
  const original = await loadOriginalReplay({ ...fixture, signal: AbortSignal.timeout(90000) });
  const downloaded = performance.now();
  let parsed;
  try {
    parsed = await decodeOriginalReplay({ session: fixture.session, parts: original.parts, module, dictionary });
  } finally {
    original.parts.length = 0;
  }
  const decoded = performance.now();
  const baselineBytes = await readFile(resolve(root, 'inputs', fixture.session, 'named.json'));
  const baseline = JSON.parse(baselineBytes);
  const final = JSON.parse(await readFile(resolve(root, 'inputs', fixture.session, 'finish.json'), 'utf8'));
  for (const field of ['level', 'mission', 'duration', 'teams', 'names']) {
    assert(isDeepStrictEqual(parsed[field], baseline[field]), `WASM output differs in ${field}`);
  }
  assert(isDeepStrictEqual((parsed.kills ?? []).map(verifiedKill), baseline.kills.map(verifiedKill)), 'WASM kills differ');
  assert(isDeepStrictEqual(parsed.tracks.map(verifiedTrack), baseline.tracks.map(verifiedTrack)), 'WASM tracks differ');
  assert(isDeepStrictEqual(parsed.final, final.rows), 'WASM final scoreboard differs');
  const batch = replayNicknameBatch(parsed);
  const decisions = review.matches[await contentHash(baselineBytes)];
  assert.deepEqual(Object.keys(decisions).map(Number), batch.map(({ slot }) => slot));
  const approved = batch.filter(({ slot }) => decisions[slot]).map(({ slot }) => slot);
  const sanitized = completeReplayNicknameReview(parsed, batch, approved, fixture);
  assert.equal(Object.hasOwn(sanitized, 'names'), false);
  assert.equal(Object.keys(sanitized.players).length, 32);
  const details = {};
  if (catalogue) {
    const parts = fixture.hashes.map((_, index) => ({ index, url: `https://wt-replays-cdnnow.cdn.gaijin.net/${fixture.session}/${String(index).padStart(4,'0')}.wrpl` }));
    const view = matchOfficialReplay(sanitized,{sessionIdHex:fixture.session,parts},catalogue);
    verifyMatches({version:16,matches:[view.match]},view.maps,catalogue.icons,true);
    for (const name of ['shots','contacts','combat','projectiles','captures']) details[name] = view.match[name].length;
    assert(details.shots > 0 && details.contacts > 0 && details.combat > 0, JSON.stringify(details));
  }
  console.log(JSON.stringify({ parts: fixture.hashes.length, bytes: original.total, duration: parsed.duration,
    tracks: parsed.tracks.length, kills: parsed.kills.length, players: batch.length,
    downloadMs: Math.round(downloaded - start), decodeMs: Math.round(decoded - downloaded), ...details }));
}
