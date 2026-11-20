import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeNativeCache, decodeNativeCache } from "../../previews/protection-result/native-cache.mjs";
import { readFile } from "node:fs/promises";

test("parsed resource cache preserves byte identity and rejects corruption", async () => {
  const binary = new Uint8Array([1, 2, 255, 0, 7]);
  const value = { data: { vehicleId: "fixture" }, exterior: { binary }, material: { binary }, optional: null };
  const packed = await encodeNativeCache(value);
  const decoded = await decodeNativeCache(packed);
  assert.deepEqual(decoded, value);
  assert.equal(decoded.exterior.binary, decoded.material.binary);
  const corrupt = packed.slice(); corrupt[corrupt.length - 3] ^= 1;
  await assert.rejects(() => decodeNativeCache(corrupt), /校验/);
  await assert.rejects(() => decodeNativeCache(packed.subarray(0, 63)), /无效/);
});

test("native targets bind exact weakpoint identities and fixed official byte ranges", async () => {
  const registry = JSON.parse(await readFile(new URL("../../data/protection-native-registry.json", import.meta.url)));
  assert.equal(registry.defaultVehicleId, "ussr_t_80ud");
  const catalog = JSON.parse(await readFile(new URL("../../data/protection-hd-resource-catalog.json", import.meta.url)));
  assert.deepEqual(Object.keys(registry.targets).sort(), catalog.vehicles.map(v => v.id).sort());
  assert.equal(registry.quality, "hq-only");
  for (const [key, resource] of Object.entries(registry.resources)) {
    assert.match(key, /^native-[a-z0-9_-]+\.[a-f0-9]{16}\.bin$/);
    assert(resource.sha256.startsWith(key.split(".")[1]));
    assert(Number.isInteger(resource.size) && resource.size > 0 && resource.size <= 25 * 1024 * 1024);
    if (resource.kind === "parameters") { assert.equal(resource.path, undefined); continue; }
    assert.match(resource.path, /^(?:content\/base|content\.hq\/hq_tex)\/res\/[a-zA-Z0-9_./-]+\.(?:bin|grp)$/);
    assert(!resource.path.includes(".."));
    assert(Number.isInteger(resource.offset) && resource.offset >= 0);
    assert(resource.size > 0 && resource.offset + resource.size <= resource.fullSize);
  }
  for (const target of Object.values(registry.targets)) {
    assert.equal(target.data, undefined, "Public registry must not contain gated parameters");
    assert.match(target.dataSha256, /^[a-f0-9]{64}$/);
    assert.equal(registry.resources[target.parameterResource]?.kind, "parameters");
    assert(registry.resources[target.pack] && registry.resources[target.descriptor]);
    for (const qualities of Object.values(target.textures)) for (const texture of Object.values(qualities)) {
      assert(registry.resources[texture.key]); assert.equal(texture.header.length, 32);
    }
  }
});
