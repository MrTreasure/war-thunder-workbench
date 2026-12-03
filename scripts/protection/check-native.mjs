import { Worker } from "node:worker_threads";
import { readFile, open, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from "../../previews/protection-result/engine/index.mjs";
import { decodeNativeCache } from "../../previews/protection-result/native-cache.mjs";
import { nativeExterior, nativeInterior } from "../../previews/protection-result/native-models.js";
import { batchInterior } from "../../previews/protection-result/render-models.js";
import { Box3 } from "three";

const directory = resolve(process.argv[2] || "artifacts/private-native-browser"), client = process.argv[3];
if (!client) throw Error("Usage: check-native.mjs <verified-inputs> <client>");
const registry = JSON.parse(await readFile(new URL("../../data/protection-native-registry.json", import.meta.url)));
const moduleUrl = new URL("../../previews/protection-result/native-worker.js", import.meta.url).href;
const records = [];
for (const id of ["ussr_t_80ud", "ussr_t_80ue1", "cn_ztz_96b"]) for (const detail of [true]) {
  const target = { ...registry.targets[id], data: JSON.parse(await readFile(new URL(`../../data/generated/protection-targets/${id}.json`, import.meta.url))) };
  const started = performance.now();
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(`
    import { parentPort } from 'node:worker_threads';
    globalThis.self = globalThis;
    globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
    await import(${JSON.stringify(moduleUrl)});
    parentPort.on('message', data => self.onmessage({ data }));
    parentPort.postMessage({ type: 'ready' });
  `)));
  const decoded = await new Promise((resolveResult, reject) => {
    const timeout = setTimeout(() => { void worker.terminate(); reject(Error("Native Worker timed out")); }, 120000);
    const fail = error => { clearTimeout(timeout); void worker.terminate(); reject(error); };
    worker.on("error", fail);
    worker.on("message", async data => {
      try {
        if (data.type === "ready") worker.postMessage({ type: "load", target, detail, resources: registry.resources, wasm: await readFile(join(directory, "decoder.wasm")) });
        else if (data.type === "resource") {
          const item = registry.resources[data.key];
          assert(item);
          const handle = await open(join(client, item.path));
          const bytes = new Uint8Array(item.size);
          try { assert.equal((await handle.read(bytes, 0, item.size, item.offset)).bytesRead, item.size); } finally { await handle.close(); }
          // The official descriptor is versioned independently from the local client.
          if (createHash("sha256").update(bytes).digest("hex") !== item.sha256) {
            const exact = await readFile(join(directory, "cdn-" + item.path.replaceAll("/", "_")));
            assert.equal(createHash("sha256").update(exact).digest("hex"), item.sha256);
            bytes.set(exact);
          }
          worker.postMessage({ type: "resource", id: data.id, bytes }, [bytes.buffer]);
        } else if (data.type === "error") fail(Error(data.message));
        else if (data.type === "complete") {
          clearTimeout(timeout); await worker.terminate();
          assert(data.cached?.length > 0, "Decoded cache must be produced");
          const restored = await decodeNativeCache(data.cached);
          assert.equal(restored.data.vehicleId, target.id);
          assert.deepEqual(restored.exterior.binary, data.result.exterior.binary);
          resolveResult(data.result);
        }
      } catch (error) { fail(error); }
    });
  });
  for (const model of [decoded.exterior, decoded.motion, decoded.interior]) {
    assert(model.metadata.meshes.length > 0);
    for (const mesh of model.metadata.meshes) {
      const pos = new Float32Array(model.binary.buffer, mesh.positions.offset, mesh.positions.count);
      assert([...pos].every(Number.isFinite));
      const indices = new Uint32Array(model.binary.buffer, mesh.indices.offset, mesh.indices.count);
      assert([...indices].every(index => index < pos.length / 3));
    }
  }
  assert.equal(decoded.data.vehicleId, target.id);
  const exterior = nativeExterior(decoded, { software: false, anisotropy: 1 });
  const box = new Box3().setFromObject(exterior);
  assert(!box.isEmpty() && [box.min.x, box.max.y, box.max.z].every(Number.isFinite));
  const interior = batchInterior(nativeInterior(decoded), decoded.data.parts,
    decoded.data.collision.nodes.filter(n => decoded.data.rendering.xrayFallbackParts.includes(n.name)));
  assert(interior.partCount > 10, "Interior mesh batching must retain mapped parts");
  assert.equal(Object.values(decoded.data.parts).filter(p => p.group === "crew").length, 3);
  const engine = createProtectionEngine(decoded.data);
  assert.equal(engine.capabilities.vehicleId, target.id);
  const request = { schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES, vehicleId: target.id, ammoId: "120mm_dm23", distanceM: 500, targetState: "fresh", ray: { origin: [0, 1.4, 10], direction: [0, 0, -1] } };
  const shot = await engine.fire(request);
  assert(shot.damage && !shot.damage.incomplete, "Real collision ray must produce a damage report");
  assert(shot.damage.changes.length > 0, "Shot must damage actual mapped parts");
  engine.resetDamage();
  const repeated = (await engine.fire(request)).damage;
  assert.equal(repeated.epoch, shot.damage.epoch + 1);
  assert.deepEqual({ ...repeated, epoch: 0 }, { ...shot.damage, epoch: 0 }, "Reset must reproduce damage with a new state epoch");
  const record = { vehicleId: target.id, quality: detail ? "HQ" : "base", meshes: decoded.exterior.metadata.meshes.length, textures: decoded.materials.filter(m => m.color).length, collisionNodes: decoded.data.collision.nodes.length, workerMs: Math.round(performance.now() - started) };
  records.push(record); console.log(record);
}
await writeFile(join(directory, "native-worker-check.json"), JSON.stringify({ runtime: "Node worker_threads + WebAssembly; not a browser/GPU/visual test", records }, null, 2) + "\n");
