import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseGroundFireArcs } from "./ground-fire-arcs.mjs";
import { collectGroundFireArcs } from "./collect-ground-fire-arcs.mjs";
import { gitText } from "./datamine-git-source.mjs";
const primary = {
  trigger: "gunner0",
  blk: "gamedata/weapons/gun.blk",
  limits: { yaw: [-180, 180], pitch: [-5, 15] },
  limitsTable: { lim1: [-180, -150, -4, 16], lim2: [-150, 150, -5, 14], lim3: [150, 180, -4, 16] },
};
test("base limits and directional table remain separate and exact", () => {
  const result = parseGroundFireArcs("tank", { commonWeapons: { Weapon: [primary] } }, {});
  assert.deepEqual(result.weapons[0].limits.pitch, [-5, 15]);
  assert.deepEqual(result.weapons[0].limitsTable[1], {
    id: "lim2",
    yaw: [-150, 150],
    pitch: [-5, 14],
  });
});
test("null, zero, wrapped intervals and source positions are not inferred", () => {
  const result = parseGroundFireArcs(
    "tank",
    {
      commonWeapons: {
        Weapon: [
          null,
          { limits: { yaw: [0, 0] } },
          { limits: { yaw: [170, -170], pitch: "unknown" }, limitsTable: { odd: [1, 2] } },
        ],
      },
    },
    {},
  );
  assert.equal(result.weapons[0].sourcePointer, "/commonWeapons/Weapon/1");
  assert.deepEqual(result.weapons[0].limits, { yaw: [0, 0], pitch: null });
  assert.deepEqual(result.weapons[1].limits.yaw, [170, -170]);
  assert.equal(result.weapons[1].limits.pitch, null);
  assert.deepEqual(result.weapons[1].unparsedLimitsTable, { odd: [1, 2] });
});
test("modification effects and commander dummy do not replace base weapon limits", () => {
  const model = {
    commonWeapons: { Weapon: primary },
    modifications: {
      smoke: {
        effects: {
          commonWeapons: {
            Weapon: [
              { ...primary, limits: { yaw: [-20, 20], pitch: [-2, 3] } },
              {
                triggerGroup: "commander",
                blk: "gamedata/weapons/dummy_weapon.blk",
                limits: { yaw: [-180, 180] },
              },
            ],
          },
        },
      },
    },
  };
  const result = parseGroundFireArcs("tank", model, {});
  assert.deepEqual(result.weapons[0].limits.pitch, [-5, 15]);
  assert.equal(result.variants[0].modificationId, "smoke");
  assert.deepEqual(result.variants[0].weapons[0].limits.pitch, [-2, 3]);
  assert.equal(result.variants[0].weapons[1].isDummy, true);
});
test("collector uses fixed Git blobs, has real provenance, and reports missing models", async (t) => {
  const repo = await mkdtemp(resolve(tmpdir(), "ground-arcs-"));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const g = (args) => gitText(args, { cwd: repo, allowLocal: true });
  await g(["init", "-b", "master"]);
  await writeFile(resolve(repo, "version"), "2.62.0.27\n");
  const directory = resolve(repo, "aces.vromfs.bin_u/gamedata/units/tankmodels");
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, "tank.blkx"),
    JSON.stringify({ commonWeapons: { Weapon: primary } }),
  );
  await g(["add", "."]);
  await g([
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-m",
    "fixture",
  ]);
  const commit = await g(["rev-parse", "HEAD"]);
  await writeFile(resolve(directory, "tank.blkx"), "changed checkout, not source");
  const output = await collectGroundFireArcs({
    repositoryPath: repo,
    commit,
    vehicleIds: ["tank", "missing"],
  });
  assert.deepEqual(output.vehicles.tank.weapons[0].limits.pitch, [-5, 15]);
  assert.equal(output.vehicles.missing.status, "source_absent");
  assert.equal(output.vehicles.missing.source, null);
  assert.match(output.vehicles.tank.source.sha256, /^[a-f0-9]{64}$/u);
  assert.equal(output.coverage.available, 1);
  const options = {
    repositoryPath: repo,
    commit,
    vehicleIds: ["tank", "missing"],
    verifiedCommit: commit,
  };
  const unchanged = await collectGroundFireArcs(options);
  assert.equal(unchanged.coverage.reused, 1);
  assert.deepEqual(Object.keys(unchanged.vehicles), ["missing"]);
  const updated = JSON.stringify({
    commonWeapons: { Weapon: { ...primary, limits: { pitch: [-8, 30] } } },
  });
  await writeFile(resolve(directory, "tank.blkx"), updated);
  await writeFile(resolve(directory, "new_tank.blkx"), updated);
  await g(["add", "."]);
  await g([
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-m",
    "update",
  ]);
  const changed = await collectGroundFireArcs({
    ...options,
    commit: await g(["rev-parse", "HEAD"]),
    vehicleIds: ["tank", "new_tank"],
  });
  assert.equal(changed.coverage.reused, 0);
  for (const id of ["tank", "new_tank"])
    assert.deepEqual(changed.vehicles[id].weapons[0].limits.pitch, [-8, 30]);
});
