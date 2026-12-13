import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";

async function bundle(entry, plugins = []) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    plugins,
    define: { "import.meta.env.VITE_WT_GAIJIN_PREVIEW": '"0"' },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputFiles[0].text)(
    createRequire(import.meta.url),
    module,
    module.exports,
  );
  return module.exports;
}
const { gaijinRequest } = await bundle("src/gaijin-request.ts", [
  {
    name: "fixture-transport",
    setup(builder) {
      builder.onResolve({ filter: /^\.\/player-stats-api$/ }, () => ({
        path: "stats",
        namespace: "fixture",
      }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const statsRequest=(...args)=>globalThis.gaijinFixtureRequest(...args)",
      }));
    },
  },
]);
const { ownedVehicleSource } = await bundle("src/owned-vehicle-source.ts");
const { personalVehicleResearchDisplay } = await bundle("src/vehicle-research-display.ts");
const { createRecentBattlesCache } = await bundle("src/recent-battles-cache.ts");
const { readRecentBattles, readRecentBattleDetail, battleCombatTotals, groupRecentBattles } =
  await bundle("src/recent-battles-model.ts");
const { calculate } = await bundle("src/planner.ts");
const { canUseFeature, parseFeatureSwitches } = await bundle("src/feature-access.ts");

test("only status/profile reads poll; login failures are never retried", async () => {
  const calls = [];
  globalThis.gaijinFixtureRequest = async (path, body) => {
    calls.push([path, body]);
    if (body !== undefined) throw Error("verification failed");
    return { gaijinQueryPending: calls.length === 1 };
  };
  await gaijinRequest("account/gaijin/profile");
  assert.deepEqual(
    calls.map(([path]) => path),
    ["account/gaijin/profile?async=1", "account/gaijin/profile?async=1"],
  );
  for (const path of ["account/gaijin/battles", "account/gaijin/profile?cached=1"]) {
    calls.length = 0;
    await gaijinRequest(path);
    assert.deepEqual(calls, [[path, undefined]]);
  }
  for (const path of ["login", "verify"]) {
    calls.length = 0;
    await assert.rejects(
      gaijinRequest(`account/gaijin/${path}`, { fixture: true }),
      /verification failed/,
    );
    assert.equal(calls.length, 1);
  }
  const controller = new AbortController();
  controller.abort();
  calls.length = 0;
  await assert.rejects(gaijinRequest("account/gaijin/status", undefined, controller.signal));
  assert.equal(calls.length, 0);
  delete globalThis.gaijinFixtureRequest;
});

test("authoritative ownership cannot borrow a different Gaijin UID; research is not purchase", () => {
  const binding = { uid: "11", vehicles: [{ id: "public" }] };
  const connected = { status: "connected", uid: "22" };
  assert.deepEqual([...ownedVehicleSource(true, binding, connected, null)], []);
  assert.deepEqual(
    [...ownedVehicleSource(true, binding, connected, { uid: "22", owned: ["private"] })],
    ["private"],
  );
  assert.deepEqual(
    [...ownedVehicleSource(false, binding, connected, { uid: "22", owned: ["private"] })],
    [],
  );
  assert.deepEqual(
    [...ownedVehicleSource(true, binding, { status: "disconnected" }, null)],
    ["public"],
  );
  const unit = { rp: 100, wikiDetails: { purchase: { currency: "SL", amount: 25000 } } };
  assert.deepEqual(personalVehicleResearchDisplay(unit, 100, false), {
    remainingRp: 0,
    pendingPurchaseSl: 25000,
  });
  assert.deepEqual(personalVehicleResearchDisplay(unit, null, false), {
    remainingRp: undefined,
    pendingPurchaseSl: undefined,
  });
  assert.deepEqual(personalVehicleResearchDisplay({ rp: null }, 100, false), {
    remainingRp: undefined,
    pendingPurchaseSl: undefined,
  });
});

test("server expiry controls battle caching, failures preserve the last read and scopes stay isolated", async () => {
  let now = 1000,
    reads = 0;
  const cache = createRecentBattlesCache(() => now);
  const read = async () => {
    reads++;
    return { items: ["A"], cacheExpiresAt: new Date(3000).toISOString() };
  };
  await cache.load("account-A:11", read);
  await cache.load("account-A:11", read);
  assert.equal(reads, 1);
  await assert.rejects(
    cache.load(
      "account-A:11",
      async () => {
        throw Error("offline");
      },
      true,
    ),
  );
  assert.deepEqual(await cache.load("account-A:11", read), ["A"]);
  now = 3001;
  await cache.load("account-A:11", read);
  assert.equal(reads, 2);
  let finish;
  const old = cache.load(
    "account-A:11",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    true,
  );
  await Promise.resolve();
  const fresh = async () => ({ items: ["B"], cacheExpiresAt: new Date(5000).toISOString() });
  await cache.load("account-B:22", fresh);
  finish({ items: ["old"], cacheExpiresAt: new Date(5000).toISOString() });
  await old;
  assert.deepEqual(await cache.load("account-B:22", fresh), ["B"]);
});

test("battle payload verifies UID and leaves unknown rewards unknown", () => {
  assert.throws(() => readRecentBattles({ uid: "other", items: [] }, "11"));
  const rows = readRecentBattles(
    {
      uid: "11",
      items: [
        { id: "one", time: 10000, researchPoints: 50, silverLions: 1000, seconds: 60 },
        { id: "two", time: 10100, researchPoints: null, seconds: 60 },
      ],
    },
    "11",
  );
  const [round] = groupRecentBattles(rows);
  assert.equal(round.items.length, 2);
  assert.equal(round.researchPoints, null);
  assert.equal(round.rpPerHour, null);
});

test("summary-only lists retain counters and details verify the exact UID and battle", () => {
  const response = {
    uid: "11",
    items: [{ id: "one", time: 10000, assists: 3, captures: 2, premiumApplied: true }],
  };
  const [battle] = readRecentBattles(response, "11");
  assert.equal(battle.details, undefined);
  assert.deepEqual(battleCombatTotals(battle), [null, null, 3, 2]);
  assert.equal(readRecentBattleDetail(response, "11", "one").premiumApplied, true);
  assert.throws(() => readRecentBattleDetail(response, "12", "one"));
  assert.throws(() => readRecentBattleDetail(response, "11", "other"));
});

test("details load on demand, deduplicate expansion, invalidate on list refresh and isolate accounts", async () => {
  const cache = createRecentBattlesCache(() => 1000);
  const list = async () => ({
    items: [{ id: "one" }],
    cacheExpiresAt: new Date(5000).toISOString(),
  });
  let reads = 0;
  const detail = async () => {
    reads++;
    return { id: "one" };
  };
  await cache.load("first", list);
  assert.equal(reads, 0, "Reading the list never reads detail bodies");
  await Promise.all([cache.detail("first", "one", detail), cache.detail("first", "one", detail)]);
  await cache.detail("first", "one", detail);
  assert.equal(reads, 1);
  await cache.load("first", list, true);
  await cache.detail("first", "one", detail);
  assert.equal(reads, 2);
  await cache.detail("second", "one", detail);
  assert.equal(reads, 3);
  await assert.rejects(
    cache.detail("second", "failed", async () => {
      throw Error("offline");
    }),
  );
  await cache.detail("second", "failed", detail);
  assert.equal(reads, 4, "Failed detail reads can be retried");
});

test("planner deducts every known vehicle's investment and preserves manual drafts", () => {
  const node = (id, req, rp) => ({
    id,
    req,
    members: [{ id, name: id, side: "research", kind: "research", rank: "I", req, rp }],
  });
  const tree = {
    ranks: [
      {
        rank: "I",
        research: [node("first", null, 100), node("target", "first", 300)],
        special: [],
      },
    ],
  };
  const options = { target: "target", progress: 20, gates: {} },
    original = JSON.stringify(options);
  assert.equal(calculate(tree, options).total, 380);
  assert.equal(
    calculate(
      tree,
      options,
      new Map([
        ["first", 100],
        ["target", 80],
      ]),
    ).total,
    220,
  );
  assert.equal(
    calculate(
      tree,
      options,
      new Map([
        ["first", null],
        ["target", null],
      ]),
    ).total,
    380,
  );
  assert.equal(JSON.stringify(options), original);
  const result = calculate(tree, options, new Map([["first", 100]]));
  assert.equal(result.owned.has("first"), false);
  assert.equal(result.rows.find((row) => row.unit.id === "first").rp, 0);
});

test("feature policy follows verified audience and blocked accounts remain closed", () => {
  const user = {
    id: "fixture",
    applicationRole: "user",
    linkedAccounts: [{ provider: "heybox", providerUserId: "12305" }],
  };
  const flags = parseFeatureSwitches({
    schemaVersion: 2,
    flags: { "gaijin-personal": true },
    rollouts: { "gaijin-personal": { percentage: 10 } },
  });
  assert.equal(canUseFeature({ status: "authenticated", user }, flags["gaijin-personal"]), true);
  assert.equal(
    canUseFeature({ status: "authenticated", user: { ...user, applicationRole: "blocked" } }, true),
    false,
  );
  assert.equal(canUseFeature({ status: "guest", user: null }, true), false);
  assert.deepEqual(
    parseFeatureSwitches({ schemaVersion: 2, flags: { "gaijin-personal": true } })[
      "gaijin-personal"
    ],
    { percentage: 0 },
  );
});
