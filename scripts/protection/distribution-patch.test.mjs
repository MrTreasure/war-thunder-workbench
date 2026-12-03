import { strict as assert } from "node:assert";
import { test } from "node:test";
import { distributionPatch, distributionPortraitMask } from "../../docs/tank-weakpoints-preview/distribution-patch.mjs";

test("local tint follows connected passing samples without filling the tank", () => {
  const width = 100, height = 80;
  const values = new Uint8Array(width * height);
  for (let y = 10; y < 70; y++) for (let x = 10; x < 90; x++) {
    values[y * width + x] = x <= 30 + y / 2 || x > 85 ? 1 : 2;
  }
  const { mask, marked } = distributionPatch(values, width, height);
  assert.ok(marked > 12 && marked <= 4800 * 0.19);
  assert.equal(mask.filter(Boolean).length, marked);
  assert.ok(mask.every((opacity, index) => !opacity || values[index] === 1));
  assert.ok(mask.some((opacity, index) => opacity && index % width > 85));
  assert.ok(mask.some(opacity => opacity > 0 && opacity < 255));
});

test("uniform and unresolved results do not produce a local green patch", () => {
  for (const code of [0, 1, 2, 3]) {
    const { mask, marked } = distributionPatch(new Uint8Array(1600).fill(code), 40, 40);
    assert.equal(marked, 0);
    assert.ok(mask.every(value => value === 0));
  }
});


test("a small lower patch remains visible beside a dominant upper area", () => {
  const width = 120, height = 100;
  const values = new Uint8Array(width * height);
  for (let y = 8; y < 92; y++) for (let x = 8; x < 112; x++) values[y * width + x] = 2;
  for (let y = 18; y < 55; y++) for (let x = 20; x < 100; x++) values[y * width + x] = 1;
  for (let y = 77; y < 82; y++) for (let x = 54; x < 65; x++) values[y * width + x] = 1;
  const uncertain = 79 * width + 59, noise = 89 * width + 93;
  values[uncertain] = 3;
  values[noise] = 1;
  const { mask, marked, patches } = distributionPatch(values, width, height);
  assert.ok(patches >= 2);
  assert.ok(mask.slice(77 * width, 82 * width).filter(Boolean).length >= 12);
  assert.equal(mask[uncertain], 0);
  assert.equal(mask[noise], 0);
  assert.equal(mask.filter(Boolean).length, marked);
  assert.ok(marked <= Math.floor(84 * 104 * 0.19));
});


test("88A lower-front emphasis is scoped to the verified raster and never colors stopped or unknown samples", () => {
  const width = 256, height = 192;
  const values = new Uint8Array(width * height).fill(2);
  for (let y = 134; y < 150; y++) for (let x = 95; x < 160; x++) values[y * width + x] = 1;
  const stopped = 141 * width + 126, unknown = 141 * width + 127;
  values[stopped] = 2;
  values[unknown] = 3;
  const record = { modelId: "cn_ztz_88a", sampling: { width, height }, counts: { miss: 0 },
    imageSHA256: "b3464255ed27cabd9a8b07cc062276be40ed747b8c65cd8eb4b5245a83889be0" };
  const baseline = distributionPatch(values, width, height);
  const a = distributionPortraitMask(record, values);
  assert.ok(a.marked > baseline.marked);
  assert.equal(a.marked, a.mask.filter(Boolean).length);
  assert.equal(a.mask[stopped], 0);
  assert.equal(a.mask[unknown], 0);
  assert.ok(a.mask.every((opacity, index) => !opacity || values[index] === 1));
  for (const other of [{ ...record, modelId: "cn_ztz_88b" }, { ...record, imageSHA256: "0".repeat(64) }]) {
    const unchanged = distributionPortraitMask(other, values);
    assert.equal(unchanged.lower, null);
    assert.deepEqual(unchanged.mask, baseline.mask);
  }
});


test("Challenger 2 gallery keeps the continuous lower-plate rays and excludes running gear", () => {
  const width = 256, height = 192;
  const values = new Uint8Array(width * height).fill(1);
  const stopped = 136 * width + 118;
  const unknown = stopped + 1;
  values[stopped] = 2;
  values[unknown] = 3;
  const record = { modelId: "uk_challenger_ii", sampling: { width, height },
    imageSHA256: "022525562eb272fb37704be3a2da66ac67d304f3f03b4eb36f4e9e1b913039f1" };
  const { mask, marked, lighting } = distributionPortraitMask(record, values);
  assert.equal(lighting, "daylight");
  assert.equal(mask[136 * width + 130], 255);
  assert.equal(mask[136 * width + 50], 0);
  assert.equal(mask[136 * width + 210], 0);
  assert.equal(mask[stopped], 0);
  assert.equal(mask[unknown], 0);
  assert.equal(marked, mask.filter(Boolean).length);
  assert.equal(distributionPortraitMask({ ...record, imageSHA256: "0".repeat(64) }, values).lighting, undefined);
});
