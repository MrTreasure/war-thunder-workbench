import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import { contentHash } from "../docs/replay-sandbox-preview/browser-parser.mjs";
import { prepareBrowserReplay } from "../docs/replay-sandbox-preview/browser-replay.worker.mjs";
import {
  clearReplayResultCache,
  inspectReplayResultCache,
  maxReplayJsonBytes,
  purgeLegacyReplayParts,
  readReplayResultCache,
  replayCacheScope,
  saveReplayResultCache,
} from "./replay-result-cache.mjs";

const cacheDirectory = "wt-browser-replay-results-v1";
const legacyDirectory = "wt-browser-wrpl-v1";
const encryptedDirectory = "wt-replay-preview-v1";
const cacheName = "result.json.gz";
const session = "0123456789abcdef";
const parts = [new Uint8Array([1]), new Uint8Array([2, 3])];
const hashes = await Promise.all(parts.map(contentHash));
const manifest = { session, hashes };
const scope = await replayCacheScope("account-a");
const otherScope = await replayCacheScope("account-b");

function mockOpfs(context) {
  const state = { legacyReads: 0, failWrites: false };
  function directory() {
    const entries = new Map();
    const get = (name, kind, create, make) => {
      if (!entries.has(name) && create) entries.set(name, { ...make(), name, kind });
      const handle = entries.get(name);
      if (!handle) throw new DOMException("Missing", "NotFoundError");
      if (handle.kind !== kind) throw new DOMException("Wrong kind", "TypeMismatchError");
      return handle;
    };
    return {
      entries,
      async *values() { yield* entries.values(); },
      async getDirectoryHandle(name, { create = false } = {}) {
        return get(name, "directory", create, directory);
      },
      async getFileHandle(name, { create = false } = {}) {
        return get(name, "file", create, () => ({
          file: new File([], name),
          async getFile() {
            if (name.endsWith(".wrpl")) state.legacyReads++;
            return this.file;
          },
          async createWritable() {
            let candidate;
            return {
              write: async (blob) => {
                if (state.failWrites) throw new DOMException("Full", "QuotaExceededError");
                candidate = new File([blob], name);
              },
              close: async () => { this.file = candidate; },
              abort: async () => { candidate = undefined; },
            };
          },
        }));
      },
      async removeEntry(name) {
        if (!entries.delete(name)) throw new DOMException("Missing", "NotFoundError");
      },
    };
  }
  const root = directory();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    storage: { getDirectory: async () => root },
    locks: { request: async (_key, { signal }, callback) => { signal?.throwIfAborted(); return callback(); } },
  } });
  context.after(() => { Object.defineProperty(globalThis, "navigator", descriptor); });
  return { root, state };
}

async function scopedFolder(root, parent, owner = scope) {
  return (await root.getDirectoryHandle(parent, { create: true })).getDirectoryHandle(owner, { create: true });
}

function parsedReplay() {
  return {
    session, partCount: 2, level: "level", mission: "mission", duration: 1_000, hasResults: true,
    tracks: [{ key: "track", model: "model", air: false, slot: 0, points: [{ Time: 1, X: 2, Y: 3, Z: 4 }] }],
    kills: [], teams: { 0: 1, 1: 2 }, names: { 0: "Approved original", 1: "Never store this original" },
  };
}

function reviewedReplay() {
  return { ...parsedReplay(), players: { 0: { team: 1, name: "Approved original" }, 1: { team: 2, name: "玩家 #2" } } };
}

function mockReplayOpen(context) {
  const progress = [];
  const fetch = context.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.cache, "no-store");
    return new Response(parts[url.endsWith("0000.wrpl") ? 0 : 1]);
  });
  let rawParts;
  const loadDecoder = context.mock.fn(async () => async ({ parts: bytes }) => {
    assert.deepEqual(bytes, parts);
    rawParts = bytes;
    return parsedReplay();
  });
  const open = (reviewNicknames, config = {}) => prepareBrowserReplay({ ...manifest, scope, remember: true, ...config }, {
    signal: AbortSignal.timeout(10_000), loadDecoder, onProgress: (event) => progress.push(event.phase),
    reviewNicknames: async (roster, signal) => {
      assert.equal(rawParts.length, 0);
      return reviewNicknames(roster, signal);
    },
  });
  return { open, fetch, loadDecoder, progress };
}

test("writes only reviewed gzip, re-reviews cache hits once without assets or WRPL, and persists revocations", async (context) => {
  const { root } = mockOpfs(context);
  const { open, fetch, loadDecoder, progress } = mockReplayOpen(context);
  const reviewFirst = context.mock.fn(async (roster) => {
    assert.deepEqual(roster, [{ slot: 0, nickname: "Approved original" }, { slot: 1, nickname: "Never store this original" }]);
    return [0];
  });
  const first = await open(reviewFirst);
  assert.equal(reviewFirst.mock.callCount(), 1);
  assert.equal(first.bytes, 3);
  assert.equal(first.fromCache, false);
  assert.deepEqual(progress, ["downloading", "downloading", "decoding"]);
  const folder = await scopedFolder(root, cacheDirectory);
  const file = await (await folder.getFileHandle(cacheName)).getFile();
  const json = gunzipSync(await file.arrayBuffer()).toString();
  assert(!json.includes("Never store this original"));
  assert.equal(Object.hasOwn(JSON.parse(json).replay, "names"), false);

  const reviewHit = context.mock.fn(async (roster) => {
    assert.deepEqual(roster, [{ slot: 0, nickname: "Approved original" }]);
    return [];
  });
  const hit = await open(reviewHit);
  assert.equal(reviewHit.mock.callCount(), 1);
  assert.equal(hit.bytes, 0);
  assert.equal(hit.fromCache, true);
  assert.equal(hit.replay.players[0].name, "玩家 #1");
  assert.equal((await readReplayResultCache(scope, manifest)).players[0].name, "玩家 #1");
  assert.equal((await open(reviewHit)).fromCache, true);
  assert.equal(reviewHit.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(loadDecoder.mock.callCount(), 1);
});

test("review failure returns no replay and does not fall back to original WRPL", async (context) => {
  mockOpfs(context);
  const { open, fetch } = mockReplayOpen(context);
  const fail = context.mock.fn(async () => { throw Error("audit unavailable"); });
  await assert.rejects(open(fail), /audit unavailable/u);
  assert.equal(await readReplayResultCache(scope, manifest), null);
  await open(async () => [0]);
  await assert.rejects(open(fail), /audit unavailable/u);
  await assert.rejects(open(async () => undefined), /审核结果无效/u);
  assert.equal(fail.mock.callCount(), 2);
  assert.equal(fetch.mock.callCount(), 4);
});

test("a temporary review outage plays anonymous and never caches the outage as a verdict", async (context) => {
  mockOpfs(context);
  const { open, fetch } = mockReplayOpen(context);
  const outage = await open(async () => null);
  assert.equal(outage.replay.players[0].name, "玩家 #1");
  assert.equal(await readReplayResultCache(scope, manifest), null);
  assert.equal((await open(async () => [0])).replay.players[0].name, "Approved original");
  assert.equal((await open(async () => null)).replay.players[0].name, "玩家 #1");
  assert.equal((await readReplayResultCache(scope, manifest)).players[0].name, "Approved original");
  assert.equal(fetch.mock.callCount(), 4);
});

test("official playback caches only the reviewed result without inventing segment hashes", async (context) => {
  const { root } = mockOpfs(context);
  const { open, fetch } = mockReplayOpen(context);
  const official = { parts: parts.map((_, index) => ({ index,
    url: `https://wt-replays-cdnnow.cdn.gaijin.net/${session}/${String(index).padStart(4, "0")}.wrpl`,
  })) };
  assert.equal((await open(async () => [0], official)).fromCache, false);
  assert.equal((await open(async () => [0], official)).fromCache, true);
  assert.equal(fetch.mock.callCount(), 2);
  const folder = await scopedFolder(root, cacheDirectory);
  const file = await (await folder.getFileHandle(cacheName)).getFile();
  const packet = JSON.parse(gunzipSync(await file.arrayBuffer()).toString());
  assert.equal(packet.version, 3);
  assert.equal(packet.partCount, 2);
  assert.equal(Object.hasOwn(packet, "hashes"), false);
  assert.equal(Object.hasOwn(packet, "parts"), false);
  assert.equal(await readReplayResultCache(scope, manifest), null);
  const updated = { ...official, decoder: { wasm: '/replay-decoder.1234567890abcdef.wasm' } };
  assert.equal((await open(async () => [0], updated)).fromCache, false);
  assert.equal((await open(async () => [0], updated)).fromCache, true);
  assert.equal(fetch.mock.callCount(), 4);
});

test("account, session and ordered hashes bind a cache hit; cleanup cannot touch other directories", async (context) => {
  const { root, state } = mockOpfs(context);
  assert.match(scope, /^[0-9a-f]{64}$/u);
  assert.notEqual(scope, otherScope);
  assert.equal(await replayCacheScope(""), "");
  assert.equal(await saveReplayResultCache(scope, manifest, reviewedReplay()), true);
  assert.equal(await inspectReplayResultCache("../account-a"), null);
  assert.equal(await readReplayResultCache(scope, { ...manifest, hashes: hashes.toReversed() }), null);
  assert.equal(await readReplayResultCache(scope, { ...manifest, session: "fedcba9876543210" }), null);
  assert.equal(await readReplayResultCache(otherScope, manifest), null);

  const own = await scopedFolder(root, cacheDirectory);
  const other = await scopedFolder(root, cacheDirectory, otherScope);
  const copied = await other.getFileHandle(cacheName, { create: true });
  copied.file = await (await own.getFileHandle(cacheName)).getFile();
  assert.equal(await readReplayResultCache(otherScope, manifest), null);

  const ownLegacy = await scopedFolder(root, legacyDirectory);
  const otherLegacy = await scopedFolder(root, legacyDirectory, otherScope);
  const encrypted = await root.getDirectoryHandle(encryptedDirectory, { create: true });
  const oldPart = `${session}-0000.wrpl`;
  for (const folder of [ownLegacy, otherLegacy, encrypted]) await folder.getFileHandle(oldPart, { create: true });
  await ownLegacy.getFileHandle("unrelated.wrpl", { create: true });
  await ownLegacy.getDirectoryHandle(`${session}-0001.wrpl`, { create: true });
  await purgeLegacyReplayParts(scope);
  assert.deepEqual([...ownLegacy.entries.keys()], ["unrelated.wrpl", `${session}-0001.wrpl`]);
  assert(otherLegacy.entries.has(oldPart));
  assert(encrypted.entries.has(oldPart));
  assert.equal(state.legacyReads, 0);
  await clearReplayResultCache(scope);
  assert.deepEqual(await inspectReplayResultCache(scope), { count: 0, bytes: 0 });
  assert.equal((await inspectReplayResultCache(otherScope)).count, 1);
});

test("rejects malformed gzip, oversized input, and excess expansion", async (context) => {
  const { root } = mockOpfs(context);
  const folder = await scopedFolder(root, cacheDirectory);
  const handle = await folder.getFileHandle(cacheName, { create: true });
  handle.file = new File(["not gzip"], cacheName);
  assert.equal(await readReplayResultCache(scope, manifest), null);
  handle.file = { size: 24 * 1024 * 1024 + 1, stream: context.mock.fn(() => { throw Error("must not open"); }) };
  assert.equal(await readReplayResultCache(scope, manifest), null);
  assert.equal(handle.file.stream.mock.callCount(), 0);
  handle.file = new File([gzipSync(Buffer.alloc(maxReplayJsonBytes + 1, 32))], cacheName);
  assert.equal(await readReplayResultCache(scope, manifest), null);
});

test("quota and OPFS failures are optional; a failed downgrade write cannot restore a revoked name", async (context) => {
  const { state } = mockOpfs(context);
  const { open } = mockReplayOpen(context);
  state.failWrites = true;
  const result = await open(async () => [0]);
  assert.equal(result.replay.players[0].name, "Approved original");
  assert.equal(await readReplayResultCache(scope, manifest), null);
  state.failWrites = false;
  await open(async () => [0]);
  assert.equal((await open(async () => [], { remember: false })).fromCache, false);
  assert.equal((await readReplayResultCache(scope, manifest)).players[0].name, "Approved original");
  state.failWrites = true;
  const hit = await open(async () => []);
  assert.equal(hit.fromCache, true);
  assert.equal(hit.replay.players[0].name, "玩家 #1");
  assert.equal(await readReplayResultCache(scope, manifest), null);

  context.mock.method(navigator.storage, "getDirectory", async () => { throw new DOMException("Denied", "SecurityError"); });
  assert.equal((await open(async () => [])).fromCache, false);
});
