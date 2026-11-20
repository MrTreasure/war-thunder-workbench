import { strict as assert } from "node:assert";
import { test } from "node:test";
import { distributionPatch } from "../../docs/tank-weakpoints-preview/distribution-patch.mjs";

test("local tint follows connected passing samples without filling the tank", () => {
  const width = 100, height = 80;
  const values = new Uint8Array(width * height);
  for (let y = 10; y < 70; y++) for (let x = 10; x < 90; x++) {
    values[y * width + x] = x <= 30 + y / 2 || x > 85 ? 1 : 2;
  }
  const { mask, marked } = distributionPatch(values, width, height);
  assert.ok(marked > 12 && marked <= 4800 * 0.19);
  assert.equal(mask.filter(Boolean).length, marked);
  assert.ok(mask.every((opacity, index) => !opacity || values[index] === 1 && index % width <= 85));
  assert.ok(mask.some(opacity => opacity > 0 && opacity < 255));
});

test("uniform and unresolved results do not produce a local green patch", () => {
  for (const code of [0, 1, 2, 3]) {
    const { mask, marked } = distributionPatch(new Uint8Array(1600).fill(code), 40, 40);
    assert.equal(marked, 0);
    assert.ok(mask.every(value => value === 0));
  }
});
