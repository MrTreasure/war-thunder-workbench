import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";
import { createAnalysisSurface } from "../../previews/protection-result/analysis-surface.mjs";
import { createFrontalMapDisplay } from "../../previews/protection-result/frontal-map-render.mjs";

test("exact Leopard collision proxies cannot form an opaque shell over the armor display", async () => {
  const registry = JSON.parse(readFileSync(new URL("../../data/protection-native-registry.json", import.meta.url)));
  const target = registry.targets.sw_leopard_2a6nl;
  const data = JSON.parse(readFileSync(new URL(`../../data/generated/protection-targets/${target.id}.json`, import.meta.url)));
  const decode = await createNativeDecoder(readFileSync(new URL("../../artifacts/private-native-browser/decoder.wasm", import.meta.url)));
  const collision = decode(4, readFileSync(`/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources/${target.collisionPack}`), { model: target.model }).metadata;
  const display = createFrontalMapDisplay(target.id);
  const proxies = collision.nodes.filter(node => node.enabled !== false && (node.behavior & 1) && !data.parts[node.name] && !node.name.endsWith("_dm"));
  assert.deepEqual(proxies.map(node => node.name).sort(), ["cls_body", "cls_gun", "cls_turret"]);
  const proxyOnly = createAnalysisSurface(proxies, data.parts, display);
  assert.equal(proxyOnly.mesh.geometry.attributes.position.count, 0);
  const full = createAnalysisSurface(collision.nodes, data.parts, display);
  const noProxies = createAnalysisSurface(collision.nodes.filter(node => !proxies.includes(node)), data.parts, display);
  assert.deepEqual(full.mesh.geometry.attributes.position.array, noProxies.mesh.geometry.attributes.position.array);
  const unknown = collision.nodes.find(node => !data.parts[node.name] && node.name.endsWith("_dm") && (node.behavior & 1));
  assert(unknown);
  const unknownOnly = createAnalysisSurface([unknown], data.parts, display);
  assert(unknownOnly.mesh.geometry.attributes.position.count > 0);
  assert(unknownOnly.mesh.geometry.attributes.frontalPaint.array.every(value => value === 0));
  for (const surface of [proxyOnly, full, noProxies, unknownOnly]) surface.dispose();
  display.dispose();
});
