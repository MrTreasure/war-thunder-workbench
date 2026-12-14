import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createProtectionEngine, ENGINE_COORDINATES } from "../../previews/protection-result/engine/index.mjs";
import { configuredDamageEffects, selectConfiguredEffect } from "../../previews/protection-result/engine/configured-effects.mjs";
import { fragmentSourceScales, propagateSecondaryFragments } from "../../previews/protection-result/engine/secondary-fragments.mjs";
import { compileCollision } from "../../previews/protection-result/geometry.mjs";

const data = JSON.parse(readFileSync(new URL("../../data/protection-analysis.json", import.meta.url)));
const library = JSON.parse(readFileSync(new URL("../../data/protection-ammunition.json", import.meta.url)));
const round = library.shells.find(shell => shell.id === "125mm_3bm60@534157bf75f3565c");
const request = (vehicleId = data.vehicleId) => ({ schemaVersion: 1, coordinateSystem: ENGINE_COORDINATES,
  vehicleId, ammoId: round.id, distanceM: 1000, targetState: "fresh",
  ray: { origin: [0, 1.4, 10], direction: [0, 0, -1] } });

test("3BM60 fires through the generic mechanism on a different target identity without a round whitelist", async () => {
  assert(round);
  const target = structuredClone(data); target.vehicleId = "controlled-generic-target";
  const engine = createProtectionEngine(target), support = engine.ammunitionSupport({ ammoId: round.id });
  assert.equal(support.damage.supported, true);
  assert.equal(support.fragments.supported, true);
  const input = request(target.vehicleId), result = await engine.fire(input);
  assert.equal(result.request.ammoId, round.id);
  assert.equal(result.damage.shots, 1);
  assert(result.damage.changes.length > 0);
  assert(result.fragments.rays.length > 0);
  assert(result.damage.events.every(event => data.parts[event.partId]));
  assert.equal(result.verification.fullClientParityVerified, false);
});

test("missing damage parameters and unsupported propulsion are exposed before fire and do not mutate HP", async () => {
  const target = structuredClone(data);
  const original = target.shells.find(s => s.id === "120mm_dm23");
  const missing = { ...original, id: "controlled-missing-round", mass: null };
  const other = { ...original, id: "controlled-other-ballistics", ballisticModel: "DYNAMIC_KV" };
  const noEnergy = { ...original, id: "controlled-missing-energy", damageModel: { ...original.damageModel, energyTable: null } };
  target.shells.push(missing, other, noEnergy);
  const engine = createProtectionEngine(target), before = engine.damageState();
  for (const shell of [missing, other, noEnergy]) {
    const support = engine.ammunitionSupport({ ammoId: shell.id });
    assert.equal(support.path.supported, true);
    assert.equal(support.damage.supported, false);
    await assert.rejects(engine.fire({ ...request(), ammoId: shell.id }), error => error.code === "UNSUPPORTED_DAMAGE");
    assert.deepEqual(engine.damageState(), before);
  }
  const massDriven = library.shells.find(s => s.damageModel.missing.includes("fragment-sections-fixed-count"));
  assert.equal(engine.ammunitionSupport({ ammoId: massDriven.id }).fragments.supported, false);
});

test("fragment count responds to remaining capability and explicit zero scaling remains zero", () => {
  const model = round.damageModel.fragments;
  const layer = { remaining: 50, resistance: { nominalThickness: 100 } };
  const low = fragmentSourceScales(model, layer, 22), high = fragmentSourceScales(model, { ...layer, remaining: 400 }, 22);
  assert(high.count > low.count);
  assert(high.penetration > low.penetration);
  assert(high.damage > low.damage);
  const zero = structuredClone(model); zero.remainingPenetration.count = [[0, 0], [500, 0]];
  assert.equal(fragmentSourceScales(zero, layer, 22).count, 0);
});

test("a later surface of the source armor still shields secondary fragments", async () => {
  const material = { ...data.parts.loader_dm.secondaryShatter, thickness: 1000, armorQuality: 1, typeQuality: 1,
    armorThrough: 0, equivalentMax: 1e9, effectiveMax: 1e9 };
  const part = { internal: false, contactMode: "plate", secondaryShatter: material,
    damageResponse: { createSecondaryShatters: true, secondaryShatterMultiplier: 1, restrainDamage: 0 } };
  const nodes = compileCollision([{ name: "armor", kind: "Mesh", behavior: 1,
    transform: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]],
    positions: [[-10, -10, 1], [10, -10, 1], [10, 10, 1], [-10, 10, 1]], indices: [0, 2, 1, 0, 3, 2] }]);
  const shell = structuredClone(round);
  const model = shell.damageModel.fragments;
  model.sections = [{ angles: [0, 0], shatter: { count: 1, distance: 5, penetration: [5, 5], damage: [1, 1] } }];
  model.remainingPenetration = { count: [[0, 1], [500, 1]], penetration: [[0, 1], [500, 1]], damage: [[0, 1], [500, 1]] };
  model.caliberThickness = [[0, 1], [10, 1]];
  const result = await propagateSecondaryFragments({ analysis: { layers: [{ node: "armor", penetrated: true, remaining: 400,
    resistance: { nominalThickness: 100 }, exitContact: { point: [0, 0, 0], normal: [0, 0, 1] } }] }, shell,
    data: { parts: { armor: part }, rules: data.rules }, nodes, direction: [0, 0, 1], random: () => 0.5,
    damage: () => {}, cancelled: () => false, pause: async () => {}, budget: 100 });
  assert.equal(result.rays.length, 1);
  assert.equal(result.rays[0].node, "armor");
  assert.equal(result.rays[0].contacts[0].penetrated, false);
  assert(Math.abs(result.rays[0].end[2] - 1) < 1e-9);
});

test("effect selection observes strict thresholds, inheritance, exclusions and independent hit probabilities", () => {
  const types = { genericLongRod: { inherit: "generic" }, generic: {} };
  const records = [
    { damage: 10, damageType: ["generic"], fire: 1, expl: 1, source: "low" },
    { damage: 20, damageType: ["generic"], notDamageType: ["genericLongRod"], fire: 0, source: "excluded" },
    { damage: 30, damageType: ["generic"], fire: 0, source: "high" },
  ];
  assert.equal(selectConfiguredEffect(records, "genericLongRod", 10, false, types), null);
  assert.equal(selectConfiguredEffect(records, "genericLongRod", 25, false, types).source, "low");
  assert.equal(selectConfiguredEffect(records, "genericLongRod", 31, false, types).source, "high");
  const configuration = { hits: records, kills: [], missing: [] };
  const hit = configuredDamageEffects({ configuration, types, type: "genericLongRod", damage: 25, killed: false, seed: 137 });
  assert(hit.fire && hit.explosion);
  const zero = configuredDamageEffects({ configuration: { hits: [{ damage: 0, fire: 0, expl: 0 }], kills: [], missing: [] },
    type: "generic", damage: 1, killed: false, seed: 137 });
  assert.equal(zero.fire, false); assert.equal(zero.explosion, false);
});

test("configured ammo explosion honors exact fatalExplosion false, true and unknown", async () => {
  for (const fatalExplosion of [false, true, null]) {
    const target = structuredClone(data);
    for (const part of Object.values(target.parts)) if (part.group === "ammo") {
      part.damageEffects = { hits: [{ damage: 0, damageType: null, expl: 1, source: "controlled-explosion" }], kills: [], missing: [] };
      part.ammoStorage = { fatalExplosion, source: "controlled-storage" };
    }
    const engine = createProtectionEngine(target);
    const result = await engine.fire({ ...request(), ray: { origin: [2, 1.4, 10], direction: [0, 0, -1] } });
    assert(result.damage.events.some(e => e.type === "ammo-explosion"));
    assert.equal(result.damage.reason === "ammo-detonation", fatalExplosion === true);
    if (fatalExplosion === null) assert(result.damage.missing.some(reason => reason.startsWith("ammo-fatal-explosion:")));
  }
});

test("random shot verdict and reflected direction agree, without relabeling it as native parity", async () => {
  const target = structuredClone(data);
  for (const shell of target.shells) if (shell.id === "120mm_dm23") shell.compiledRicochet = shell.compiledRicochet.map(row => ({ ...row }));
  // Use the actual reconstruction transaction with a controlled contact to force
  // its ricochet branch independently from a probability curve fixture.
  const { createReconstruction } = await import("../../previews/protection-result/engine/reconstruction.mjs");
  const shell = target.shells.find(s => s.id === "120mm_dm23");
  const first = { point: [0, 0, 0], normal: [0, 0, 1], distance: 1 };
  const armor = Object.keys(target.parts).find(id => !target.parts[id].internal);
  const result = await createReconstruction(target, []).fire({ request: { ...request(), ammoId: shell.id }, first,
    analysis: { initial: 300, status: "path-penetrated", layers: [{ node: armor, members: [{ node: armor }],
      contact: first, available: 300, required: 100, penetrated: true, remaining: 200, ricochetProbability: 1 }] } }, shell);
  assert.equal(result.analysis.status, "ricochet");
  assert.equal(result.damage.reflection.basis, "local-specular-reflection");
  assert(result.damage.reflection.direction[2] > 0);
  assert.equal(result.fragments.rays.length, 0);
});
