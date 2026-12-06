import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cachedReplayNicknameBatch, completeCachedReplayNicknameReview, completeReplayNicknameReview, contentHash, loadOfficialReplay, loadOriginalReplay, replayNicknameBatch } from './browser-parser.mjs';
import { openBrowserReplay } from './browser-replay-client.mjs';
import { browserReplayMatch } from './browser-replay-view.mjs';

test('direct downloads use the fixed CDN, omit credentials and verify every part', async (context) => {
  const session = '0123456789abcdef';
  const bodies = [new Uint8Array([1]), new Uint8Array([2, 3])];
  const hashes = await Promise.all(bodies.map(contentHash));
  const fetch = context.mock.method(globalThis, 'fetch', async (value, init) => {
    const url = new URL(value);
    assert.equal(url.origin, 'https://wt-replays-cdnnow.cdn.gaijin.net');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.match(url.pathname, new RegExp(`^/${session}/000[01]\\.wrpl$`, 'u'));
    return new Response(bodies[url.pathname.endsWith('0000.wrpl') ? 0 : 1]);
  });
  const signal = AbortSignal.timeout(1000);
  const result = await loadOriginalReplay({ session, hashes, signal });
  assert.deepEqual(result, { parts: bodies, total: 3 });
  assert.equal(fetch.mock.callCount(), 2);
  await assert.rejects(loadOriginalReplay({ session, hashes: hashes.toReversed(), signal }), /校验失败/u);
  await assert.rejects(loadOriginalReplay({ session, hashes: new Array(2), signal }), /无效/u);
});

test('official manifests refuse missing, foreign or signed part URLs before fetching', async (context) => {
  const session = '0123456789abcdef';
  const parts = [0, 1].map(index => ({ index, url: `https://wt-replays-cdnnow.cdn.gaijin.net/${session}/000${index}.wrpl` }));
  const fetch = context.mock.method(globalThis, 'fetch', async () => new Response(Uint8Array.of(1)));
  for (const invalid of [parts.toReversed(), [parts[0], undefined], [parts[0], { ...parts[1], url: parts[1].url + '?private=1' }]])
    await assert.rejects(loadOfficialReplay({ session, parts: invalid }), /清单无效/u);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await loadOfficialReplay({ session, parts })).total, 2);
  assert.equal(fetch.mock.callCount(), 2);
});

test('nickname review passes slots only and omits every rejected display name', () => {
  const parsed = {
    session: '0123456789abcdef', partCount: 2, duration: 1_000, hasResults: true, level: 'level', mission: 'mission',
    tracks: [{ key: 'u1', model: 'tank', slot: 0, air: false,
      points: [{ Time: 1, X: 2, Y: 3, Z: 4, name: 'Denied' }, { Time: 2, X: 3, Z: 5 }] }],
    events: [{ time: 1, kind: 'shot', first: 8, player: 0, name: 'Denied' }],
    kills: [], teams: { 0: 2, 1: 1 }, names: { 0: 'Allowed', 1: 'Denied' }, notes: { name: 'Denied' },
  };
  const roster = replayNicknameBatch(parsed);
  assert.deepEqual(roster, [{ slot: 0, nickname: 'Allowed' }, { slot: 1, nickname: 'Denied' }]);
  const approved = completeReplayNicknameReview(parsed, roster, [0]);
  assert.deepEqual(approved.players, { 0: { team: 2, name: 'Allowed', statsQueryable: true }, 1: { team: 1, name: '玩家 #2' } });
  assert.deepEqual(approved.tracks[0].points, [{ Time: 1, X: 2, Y: 3, Z: 4 }, { Time: 2, X: 3, Z: 5 }]);
  assert.deepEqual(approved.events, [{ time: 1, kind: 'shot', first: 8, player: 0 }]);
  assert(!JSON.stringify(approved).includes('Denied'));
  const revoked = completeCachedReplayNicknameReview(approved, cachedReplayNicknameBatch(approved), []);
  assert.deepEqual(revoked.players[0], { team: 2, name: '玩家 #1' });
  for (const result of [[256], [0, 0], null, new Array(1)]) {
    assert.throws(() => completeReplayNicknameReview(parsed, roster, result), /审核结果无效/u);
  }
});

test('browser playback restores proven events and marks inferred cannon lines', () => {
  const session = '0123456789abcdef';
  const source = { key:'source', uid:4, slot:0, air:false, model:'tank', points:[1000,1260,1510].map(Time=>({Time,X:500,Z:500})) };
  const target = { key:'target', uid:8, slot:1, air:false, model:'tank', points:[1000,1260,1510].map(Time=>({Time,X:550,Z:500})) };
  const replay = { session, mission:'mission', level:'level', partCount:2, hasResults:true, duration:2000,
    tracks:[source,target], kills:[], teams:{0:1,1:2}, players:{0:{team:1},1:{team:2}}, events:[
      {time:1000,kind:'shot',player:0,first:4}, {time:1260,kind:'contact',first:4,second:8},
      {time:1260,kind:'severe',player:0,first:4,second:8,model:'tank'}, {time:1260,kind:'capture',player:0},
      {time:1510,kind:'double',player:0,award:'double_kill_ground'},
    ] };
  const fixture = { session, mission:'mission', level:'level', partCount:2, map:'map', bounds:[[0,0],[1000,1000]],
    spanMeters:[1000,1000], mapMarks:[{kind:'capture', icon:'A', x:.5, y:.5}], weapons:{}, vehicles:{}, rounds:{ap:{speed:800}} };
  const match = browserReplayMatch(replay, fixture);
  assert.deepEqual(match.shots, [{time:1000,track:'u1'}]);
  assert.deepEqual(match.contacts, [{time:1260,pair:['u1','u2']}]);
  assert.deepEqual(match.captures, [{time:1260,point:'A',team:1}]);
  assert.deepEqual(match.combat.map(event=>event.kind), ['severe','double']);
  assert.equal(match.combat[1].awardKey, 'double_kill_ground');
  assert.deepEqual(match.projectiles.map(({kind,icon,damageIndex})=>({kind,icon,damageIndex})), [{kind:'estimated',icon:null,damageIndex:0}]);
  assert.deepEqual(browserReplayMatch(replay,{...fixture,mapMarks:[...fixture.mapMarks,{kind:'capture',icon:'B',x:.52,y:.5}]}).captures, []);
});

test('the client passes config through, dispatches review and exposes cache-hit semantics', async (context) => {
  let worker;
  class MockWorker extends EventTarget {
    constructor() {
      super();
      worker = this;
      this.sent = [];
    }
    postMessage(data) { this.sent.push(data); }
    terminate() { this.terminated = true; }
    receive(data) { this.dispatchEvent(new MessageEvent('message', { data })); }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: MockWorker });
  context.after(() => { Reflect.deleteProperty(globalThis, 'Worker'); });
  const config = { session: '0123456789abcdef', hashes: ['a'.repeat(64), 'b'.repeat(64)],
    scope: 'c'.repeat(64), remember: true, decoder: { runtime: 'local.js' } };
  const roster = [{ slot: 0, nickname: 'Previously reviewed' }];
  const phases = [];
  const reviewNicknames = context.mock.fn(async (items, signal) => {
    assert.deepEqual(items, roster);
    assert.equal(signal.aborted, false);
    return [];
  });
  const result = openBrowserReplay(config, { reviewNicknames, onProgress: ({ phase }) => phases.push(phase) });
  assert.equal(worker.sent[0], config);
  worker.receive({ type: 'review', requestId: 'check', roster });
  await Promise.resolve();
  assert.deepEqual(worker.sent[1], { type: 'review-result', requestId: 'check', ok: true, approvedSlots: [] });
  const replay = { players: { 0: { team: 1, name: '玩家 #1' } } };
  worker.receive({ type: 'ready', replay, bytes: 0, fromCache: true });
  assert.deepEqual(await result, { replay, bytes: 0, fromCache: true });
  assert.equal(worker.terminated, true);
  assert.deepEqual(phases, ['reviewing']);

  const duplicate = openBrowserReplay(config, { reviewNicknames });
  worker.receive({ type: 'review', requestId: 'first', roster });
  worker.receive({ type: 'review', requestId: 'second', roster });
  await assert.rejects(duplicate, /重复/u);
  assert.equal(reviewNicknames.mock.callCount(), 2);
  assert.equal(worker.terminated, true);
});
