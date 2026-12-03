import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from "../../previews/protection-result/engine/index.mjs";
import { createReconstruction } from "../../previews/protection-result/engine/reconstruction.mjs";
const data = JSON.parse(readFileSync(new URL("../../data/protection-analysis.json", import.meta.url)));
const withoutEpoch = ({ epoch: _epoch, ...value }) => value;
const request = (x = 0) => ({ schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES,
  vehicleId: data.vehicleId, ammoId: "120mm_dm23", distanceM: 500, targetState: "fresh",
  ray: { origin: [x, 1.4, 10], direction: [0, 0, -1] } });
test("real model ray damages crew and fragments; repeated shots persist; reset reproduces result", async () => {
  const engine = createProtectionEngine(data), input = request();
  const a = await engine.fire(input);
  assert.equal(a.damage.parts.loader_dm.healthUnits, 0);
  assert(a.damage.crewAlive < a.damage.crewKnown);
  assert(a.fragments.rays.length > 0);
  assert(a.fragments.sources.length > 0);
  assert(a.damage.events.some(e => e.type === "part-damage"));
  assert(a.damage.changes.some(c => c.mechanisms.includes("fragment")));
  const beforeInspection = engine.damageState();
  engine.evaluate(input); engine.inspect(input.ray);
  await engine.simulate(input);
  assert.deepEqual(engine.damageState(), beforeInspection);
  const b = await engine.fire(input);
  if (a.damage.destroyed) {
    assert.equal(b.damage.blocked, true);
    assert.equal(b.damage.shots, 1);
    assert.deepEqual(b.damage.parts, a.damage.parts);
  } else {
    assert.equal(b.damage.shots, 2);
    assert(!b.damage.changes.some(c => c.id === "loader_dm"));
    assert(b.damage.parts.turret_side_dm.healthUnits <= a.damage.parts.turret_side_dm.healthUnits);
  }
  engine.resetDamage();
  const repeat = await engine.fire(input);
  assert.equal(repeat.damage.epoch, a.damage.epoch + 1);
  assert.deepEqual(withoutEpoch(repeat.damage), withoutEpoch(a.damage));
});
test("engine loss disables mobility without declaring a kill; ammo detonation locks damage until reset", async () => {
  const fixture = structuredClone(data);
  for (const part of Object.values(fixture.parts)) if (part.group === "ammo") {
    part.damageEffects = { hits: [], kills: [{ damageType: null, notDamageType: null, damage: null, expl: 1, source: "controlled-test-effect" }], missing: [] };
    part.ammoStorage = { fatalExplosion: true, source: "controlled-test-storage" };
  }
  const engine = createProtectionEngine(fixture);
  const motor = await engine.fire(request(-2));
  assert.equal(motor.damage.mobility, false);
  assert.equal(motor.damage.destroyed, false);
  engine.resetDamage();
  const ammo = await engine.fire(request(2));
  assert.equal(ammo.damage.destroyed, true);
  assert.equal(ammo.damage.reason, "ammo-detonation");
  const again = await engine.fire(request(2));
  assert.equal(again.damage.blocked, true);
  assert.equal(again.damage.shots, 1);
  assert.deepEqual(again.damage.parts, ammo.damage.parts);
  const snapshot = engine.damageState(); snapshot.parts.loader_dm.healthUnits = 0;
  assert.equal(engine.damageState().parts.loader_dm.healthUnits, 65535);
  assert.equal(engine.resetDamage().destroyed, false);
});
test("small repeated damage accumulates until crew loss terminates the local model", async () => {
  const engine = createReconstruction(data, []);
  const original = data.shells.find(s => s.id === "120mm_dm23");
  const shell = { ...original, muzzleSpeed: 100, mass: 1, Cx: 0, fragmentPreview: null,
    damageModel: { ...original.damageModel, subcaliberMassTable: null, damageCaliber: 0.12, caliber: 0.12, fragments: null } };
  const result = { request: request(), analysis: { initial: 1, status: "path-penetrated", layers: [{
    members: ["loader_dm", "driver_dm", "gunner_dm"].map(node => ({ node })),
    node: "loader_dm", available: 1, required: 0, penetrated: true, ricochetProbability: 0,
  }] } };
  let shot = await engine.fire(result, shell);
  assert(shot.damage.parts.loader_dm.hp > 0 && shot.damage.parts.loader_dm.hp < 40);
  assert.equal(shot.damage.destroyed, false);
  for (let i = 0; i < 30 && !shot.damage.destroyed; i++) shot = await engine.fire(result, shell);
  assert.equal(shot.damage.destroyed, true);
  assert.equal(shot.damage.reason, "crew-loss");
  assert.equal(shot.damage.crewAlive, 1);
});
test("cancellation, overlapping fire and reset during async fragments cannot commit stale HP", async () => {
  const engine = createProtectionEngine(data), fresh = engine.damageState();
  assert.equal(await engine.fire(request(), { cancelled: () => true }), null);
  assert.deepEqual(withoutEpoch(engine.damageState()), withoutEpoch(fresh));
  let called = false;
  const pending = await engine.fire(request(), { pause: async () => { called = true; engine.resetDamage(); } });
  // Every fire transaction yields before work; reset invalidates its snapshot.
  assert(called);
  assert.equal(pending, null);
  assert.deepEqual(withoutEpoch(engine.damageState()), withoutEpoch(fresh));
  const concurrent = await Promise.all([engine.fire(request()), engine.fire(request())]);
  assert.equal(concurrent.filter(Boolean).length, 1);
  assert.equal(engine.damageState().shots, 1);
});
test("unsupported rounds never mutate cumulative damage", async () => {
  const engine = createProtectionEngine(data), before = engine.damageState();
  await assert.rejects(engine.fire({ ...request(), ammoId: "120mm_dm12" }));
  assert.deepEqual(engine.damageState(), before);
});
test("real Worker transports cumulative shot state and reset while hover stays read-only", { timeout: 15000 }, async t => {
  const worker = new Worker(new URL("./test-support/worker-harness.mjs", import.meta.url));
  t.after(() => worker.terminate());
  const send = async message => {
    const pending = new Promise(resolve => {
      const listen = reply => {
        if (reply.type === "fragment-progress") return;
        worker.off("message", listen); resolve(reply);
      };
      worker.on("message", listen);
    });
    worker.postMessage(message);
    const reply = await pending;
    assert.notEqual(reply.type, "error", reply.message);
    return reply;
  };
  assert.equal((await send({ type: "init", data })).type, "ready");
  const input = request();
  const message = { type: "hit", id: 1, revision: 1, shot: true, reconstruction: true,
    shell: input.ammoId, distance: input.distanceM, ...input.ray };
  const hit = await send(message);
  assert.equal(hit.damage.shots, 1);
  assert(hit.damage.crewAlive < hit.damage.crewKnown);
  assert.equal(hit.fragments.kind, "reconstructed-damage");
  const hover = await send({ ...message, id: 2, shot: false, reconstruction: false });
  assert.equal(hover.damage, undefined);
  const second = await send({ ...message, id: 3 });
  assert.equal(second.damage.shots, hit.damage.destroyed ? 1 : 2);
  const reset = await send({ type: "reset-damage" });
  assert.equal(reset.damage.shots, 0);
  assert.equal(reset.damage.crewAlive, 4);
  assert.deepEqual(withoutEpoch((await send({ ...message, id: 4 })).damage), withoutEpoch(hit.damage));
});
