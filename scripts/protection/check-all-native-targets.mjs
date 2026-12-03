import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from "../../previews/protection-result/engine/index.mjs";
import { transformPoint } from "../../previews/protection-result/geometry.mjs";

const root = resolve(import.meta.dirname, "../..");
const client = process.env.WT_NATIVE_CLIENT;
if (!client) throw Error("WT_NATIVE_CLIENT is required");
const registry = JSON.parse(await readFile(join(root, "data/protection-native-registry.json")));
const decode = await createNativeDecoder(await readFile(join(root, "artifacts/private-native-browser/decoder.wasm")));
const records = [], failures = [];
for (const target of Object.values(registry.targets)) {
  try {
    const data = JSON.parse(await readFile(join(root, "data/generated/protection-targets", target.id + ".json")));
    const resource = registry.resources[target.collisionPack ?? target.pack];
    data.collision = decode(4, await readFile(join(client, resource.path)), { model: target.model }).metadata;
    const hidden = new Set(data.rendering.hiddenNodes);
    for (const node of data.collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ""));
    const crew = data.collision.nodes.find(node => node.enabled && data.parts[node.name]?.group === "crew");
    assert(crew, "Crew geometry missing");
    const points = crew.positions.map(p => transformPoint(p, crew.transform));
    const center = [0, 1, 2].map(axis => (Math.min(...points.map(p => p[axis])) + Math.max(...points.map(p => p[axis]))) / 2);
    const engine = createProtectionEngine(data);
    const request = { schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES, vehicleId: target.id,
      ammoId: "120mm_dm23", distanceM: 500, targetState: "fresh", ray: { origin: [center[0], center[1], center[2] + 30], direction: [0, 0, -1] } };
    const result = await engine.fire(request);
    assert(result.damage && !result.damage.incomplete, "Damage calculation did not complete");
    engine.resetDamage();
    const repeated = (await engine.fire(request)).damage;
    assert.equal(repeated.epoch, result.damage.epoch + 1);
    assert.deepEqual({ ...repeated, epoch: 0 }, { ...result.damage, epoch: 0 });
    records.push({ id: target.id, layers: result.analysis.layers.length, damageChanges: result.damage.changes.length, destroyed: result.damage.destroyed, unresolvedParts: data.unresolvedParts?.length ?? 0 });
    console.log(`${records.length + failures.length}/${Object.keys(registry.targets).length} ${target.id} passed`);
  } catch (error) { failures.push({ id: target.id, error: error.message }); console.log(`${target.id} FAILED: ${error.message}`); }
}
await writeFile(join(root, "artifacts/private-native-browser/all-target-shot-check.json"), JSON.stringify({
  runtime: "Node WASM plus reconstructed engine; one original-geometry side ray and reset per vehicle, not native game parity or visual acceptance", records, failures,
}, null, 2));
if (failures.length) process.exitCode = 1;
