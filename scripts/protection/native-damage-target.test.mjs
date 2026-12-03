import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";
import { transformPoint } from "../../previews/protection-result/geometry.mjs";
import { createProtectionEngine, ENGINE_COORDINATES } from "../../previews/protection-result/engine/index.mjs";

test("exact Swedish Leopard 2A6 target and T-90M 3BM60 at 1000m complete damage and reproducible reset on verified native collision", async () => {
  const registry = JSON.parse(readFileSync(new URL("../../data/protection-native-registry.json", import.meta.url)));
  const attackers = JSON.parse(readFileSync(new URL("../../data/protection-attackers.json", import.meta.url)));
  const target = registry.targets.sw_leopard_2a6nl;
  const ammo = attackers.vehicles.find(v => v.id === "ussr_t_90m_2020").shells.find(s => s.name === "3BM60");
  const record = registry.resources[target.collisionPack ?? target.pack];
  const root = process.env.WT_NATIVE_RESOURCES ?? "/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources";
  const bytes = readFileSync(join(root, target.collisionPack ?? target.pack));
  assert.equal(bytes.length, record.size);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), record.sha256);
  const decoder = await createNativeDecoder(readFileSync(new URL("../../artifacts/private-native-browser/decoder.wasm", import.meta.url)));
  const dataBytes = readFileSync(new URL(`../../data/generated/protection-targets/${target.id}.json`, import.meta.url));
  assert.equal(createHash("sha256").update(dataBytes).digest("hex"), target.dataSha256);
  const data = JSON.parse(dataBytes);
  data.collision = decoder(4, bytes, { model: target.model }).metadata;
  const hidden = new Set(data.rendering.hiddenNodes);
  for (const node of data.collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ""));
  const crew = data.collision.nodes.find(node => node.enabled && data.parts[node.name]?.group === "crew");
  assert(crew);
  const points = crew.positions.map(p => transformPoint(p, crew.transform));
  const center = [0, 1, 2].map(axis => (Math.min(...points.map(p => p[axis])) + Math.max(...points.map(p => p[axis]))) / 2);
  const engine = createProtectionEngine(data, { datasetId: target.dataSha256 });
  assert.equal(engine.ammunitionSupport({ ammoId: ammo.engineId }).damage.supported, true);
  assert.equal(engine.ammunitionSupport({ ammoId: ammo.engineId }).fragments.supported, true);
  assert.equal(data.parts.ammo_turret_01_dm.ammoStorage.fatalExplosion, false);
  assert.equal(data.parts.ammo_body_01_dm.ammoStorage.fatalExplosion, true);
  const input = { schemaVersion: 1, coordinateSystem: ENGINE_COORDINATES, vehicleId: target.id,
    ammoId: ammo.engineId, distanceM: 1000, targetState: "fresh",
    ray: { origin: [center[0], center[1], center[2] + 20], direction: [0, 0, -1] } };
  const shot = await engine.fire(input);
  assert.equal(shot.damage.incomplete, undefined);
  assert(shot.damage.changes.length > 0);
  assert(shot.fragments.rays.length > 0);
  assert(shot.fragments.sources.length > 0);
  assert.equal(shot.request.ammoId, ammo.engineId);
  assert.equal(shot.datasetId, target.dataSha256);
  // Front lower hull: the verified body_front solid is penetrated; a later
  // engine stop must not be displayed as failure to enter the vehicle.
  const lower = engine.evaluate({ ...input, ray: { origin: [15, 1, 0], direction: [-1, 0, 0] } });
  assert(lower.analysis.layers.find(l => l.node === "body_front_dm").penetrated);
  assert.equal(lower.analysis.layers.at(-1).node, "engine_dm");
  assert.equal(lower.verdicts.path, "stopped");
  assert.equal(lower.verdicts.armor, "penetrated");
  const cheek = engine.evaluate({ ...input, ray: { origin: [15, 1.8, 0.7], direction: [-1, 0, 0] } });
  assert.equal(cheek.verdicts.armor, "stopped");
  const frame = { width: 1, height: 1, minX: -4, maxX: 8, startX: 15, maxY: 1.005, minZ: -0.005, step: 0.01 };
  for (const criterion of ["armor", "path"]) {
    let final;
    for await (const chunk of engine.sampleFrontalMap({ ammoId: ammo.engineId, distanceM: 1000, frame, criterion }, { pause: async () => {} })) final = chunk;
    assert.equal(final.texels[0], criterion === "armor" ? 1 : 2);
  }
  const before = engine.damageState();
  engine.evaluate(input);
  assert.deepEqual(engine.damageState(), before);
  const reset = engine.resetDamage();
  assert.equal(reset.epoch, shot.damage.epoch + 1);
  const replay = await engine.fire(input);
  const { epoch: _a, ...a } = shot.damage, { epoch: _b, ...b } = replay.damage;
  assert.deepEqual(b, a);
  assert.deepEqual(replay.fragments, shot.fragments);
});
