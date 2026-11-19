import { test } from "node:test";
import assert from "node:assert/strict";
import { compileCollision } from "../../previews/protection-result/geometry.mjs";
import { analyzeKineticPath } from "../../previews/protection-result/shot.mjs";
const plate = (name, z) => ({
  name,
  kind: "Mesh",
  behavior: 1,
  transform: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 0],
  ],
  positions: [
    [-2, -2, z],
    [2, -2, z],
    [2, 2, z],
    [-2, 2, z],
  ],
  indices: [0, 1, 2, 0, 2, 3],
});
const part = (thickness) => ({
  contactMode: "plate",
  kinetic: {
    thickness,
    armorQuality: 1,
    typeQuality: 1,
    equivalentMax: 1e6,
    effectiveMax: 1e6,
    minSolidThickness: 0,
    ignoreSolidDimension: false,
    armorThrough: 0,
    allowRicochet: false,
  },
});
const input = {
  nodes: compileCollision([plate("front", 0), plate("rear", -1)]),
  parts: { front: part(25), rear: part(80) },
  shell: {
    maxDistance: 10000,
    damageCaliber: 0.032,
    penetrationTable: [
      [0, 100],
      [10000, 0],
    ],
  },
  rules: { maxArmorEffectiveScale: 20, minCaliberForSlopeEffect: 29, armorBreachK: 7 },
  distance: 500,
  origin: [0, 0, 5],
  direction: [0, 0, -1],
};
test("a real ray crosses two plates and residual capability stops at the second", () => {
  const result = analyzeKineticPath(input);
  assert.equal(result.status, "stopped");
  assert.equal(result.layers.length, 2);
  assert.equal(result.layers[0].available, 95);
  assert.equal(result.layers[0].remaining, 70);
  assert(result.layers[1].available < 70 && result.layers[1].available > 69.98);
  assert.equal(result.layers[1].penetrated, false);
});
test("penetration success is conditional on the explicit supported contact mode", () => {
  const result = analyzeKineticPath({ ...input, parts: { front: part(25), rear: part(20) } });
  assert.equal(result.status, "path-penetrated");
  const unsupported = analyzeKineticPath({
    ...input,
    parts: { front: { ...part(25), contactMode: undefined }, rear: part(20) },
  });
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.layers.length, 0);
});
test("missing penetration data and missed geometry never produce a success verdict", () => {
  assert.equal(
    analyzeKineticPath({ ...input, shell: { ...input.shell, penetrationTable: [] } }).status,
    "unsupported",
  );
  assert.equal(analyzeKineticPath({ ...input, origin: [20, 20, 5] }).status, "miss");
});
test("overlapping solid and plate geometry remains unresolved instead of double-counted", () => {
  const solid = plate("solid", 0),
    back = plate("exit", -2);
  solid.positions.push(...back.positions);
  solid.indices.push(4, 6, 5, 4, 7, 6);
  solid.behavior = 7;
  const result = analyzeKineticPath({
    ...input,
    nodes: compileCollision([solid, plate("rear", -1)]),
    parts: { solid: { ...part(25), contactMode: "solid" }, rear: part(20) },
  });
  assert.equal(result.status, "unsupported");
  assert.equal(result.reason, "overlapping-armor");
  assert.equal(result.layers.length, 0);
});
