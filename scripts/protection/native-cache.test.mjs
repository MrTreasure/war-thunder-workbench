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
  assert.deepEqual(Object.keys(registry.targets).sort(), ["cn_ztz_96b", "ussr_t_80ud", "ussr_t_80ue1"]);
  for (const [key, resource] of Object.entries(registry.resources)) {
    assert.match(key, /^native-[a-z0-9_-]+\.[a-f0-9]{16}\.bin$/);
    assert(resource.sha256.startsWith(key.split(".")[1]));
    assert.match(resource.path, /^(?:content\/base|content\.hq\/hq_tex)\/res\/[a-zA-Z0-9_./-]+\.(?:bin|grp)$/);
    assert(!resource.path.includes(".."));
    assert(Number.isInteger(resource.offset) && resource.offset >= 0);
    assert(resource.size > 0 && resource.offset + resource.size <= resource.fullSize);
  }
  for (const target of Object.values(registry.targets)) {
    assert.equal(target.data.vehicleId, target.id);
    assert(!target.data.collision, "Preconverted geometry must not replace browser decoding");
    assert.equal(Object.values(target.data.parts).filter(p => p.group === "crew").length, 3);
    assert(registry.resources[target.pack] && registry.resources[target.descriptor]);
    for (const qualities of Object.values(target.textures)) for (const texture of Object.values(qualities)) {
      assert(registry.resources[texture.key]); assert.equal(texture.header.length, 32);
    }
  }
});
