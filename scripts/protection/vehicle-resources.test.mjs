import { test } from "node:test";
import assert from "node:assert/strict";
import { vehicleResourceGroups, loadedVehicleIds } from "../../previews/protection-result/vehicle-resources.mjs";

test("vehicle resource sizes deduplicate shared dependencies and cleanup keeps shared files", () => {
  const target = id => ({ id, pack: id, descriptor: "descriptor", textureNames: [id, "shared"], textures: {
    [id]: { base: { key: id + "-base" }, hq: { key: id + "-hq" } }, shared: { base: { key: "shared" } },
  } });
  const registry = { wasm: "wasm", targets: { a: target("a"), b: target("b") } };
  const manifest = Object.fromEntries(["a", "b", "descriptor", "wasm", "a-base", "a-hq", "b-base", "b-hq", "shared"].map(key => [key, { size: 10 }]));
  const files = ["a", "b", "a-base", "shared", "descriptor", "native-decoded-a-base.hash.bin"].map(name => ({ name, size: 10 }));
  const [a, b] = vehicleResourceGroups(registry, manifest, files);
  assert.equal(a.baseBytes, 50); assert.equal(a.highBytes, 50);
  assert.equal(a.cachedBytes, 30); assert.equal(a.sharedBytes, 20);
  assert.deepEqual(a.clearNames, ["a", "a-base", "native-decoded-a-base.hash.bin"]);
  assert.deepEqual(b.clearNames, ["b"]);
});

test("resource shelf contains only the active vehicle and cached decoded vehicles", () => {
  const registry = { targets: { current: {}, cached: {}, unloaded: {} } };
  const files = ["native-decoded-cached-hq.0123456789abcdef.bin", "native-decoded-unknown-hq.0123456789abcdef.bin", "native-shared.0123456789abcdef.bin"].map(name => ({ name }));
  assert.deepEqual([...loadedVehicleIds(registry, files, "current")].sort(), ["cached", "current"]);
  assert.deepEqual([...loadedVehicleIds(registry, [], "current")], ["current"]);
});
