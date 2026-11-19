import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculatePlateResistance,
  calculateSolidResistance,
  resolveDamageTypeValue,
  applySlopeResistance,
} from "../../previews/protection-result/armor.mjs";
const base = {
  thickness: 100,
  armorQuality: 1,
  typeQuality: 1,
  normalCosine: 1,
  equivalentMax: 1e6,
  effectiveMax: 1e6,
  angleMultiplierMax: 20,
  integrity: 1,
};
test("thin plate native branch separates nominal, geometric and equivalent thickness", () => {
  assert.deepEqual(calculatePlateResistance({ ...base, armorQuality: 1.01, normalCosine: 0.5 }), {
    quality: 1.0099999904632568,
    nominalThickness: 100,
    pathThickness: 200,
    normalEquivalent: 101,
    effectiveEquivalent: 202,
    armorThrough: 1,
  });
});
test("native caps apply before integrity and grazing geometry has a bounded multiplier", () => {
  assert.deepEqual(
    calculatePlateResistance({
      ...base,
      armorQuality: 1.25,
      normalCosine: 0.5,
      equivalentMax: 80,
      effectiveMax: 150,
      integrity: 0.5,
    }),
    {
      quality: 0.625,
      nominalThickness: 50,
      pathThickness: 100,
      normalEquivalent: 40,
      effectiveEquivalent: 75,
      armorThrough: 0.5,
    },
  );
  assert.equal(calculatePlateResistance({ ...base, normalCosine: 0 }).pathThickness, 2000);
  assert.equal(
    calculatePlateResistance({ ...base, thickness: 20, normalCosine: 0.1, effectiveMax: 20 })
      .effectiveEquivalent,
    20,
  );
});
test("unknown material inputs cannot become a default steel result", () => {
  assert.throws(() => calculatePlateResistance({ ...base, armorQuality: undefined }));
  assert.throws(() => calculatePlateResistance({ ...base, normalCosine: NaN }));
  assert.throws(() => calculatePlateResistance({ ...base, integrity: 2 }));
});
test("solid traversal uses ray length and its separate normal-equivalent cap", () => {
  const actual = calculateSolidResistance({
    ...base,
    traversedMetres: 0.25,
    nominalFloorScale: 0.1,
    minSolidThickness: 5,
    armorQuality: 1.25,
    normalCosine: 0.5,
    equivalentMax: 80,
    integrity: 0.5,
  });
  assert.deepEqual(actual, {
    quality: 0.625,
    nominalThickness: 50,
    pathThickness: 125,
    normalEquivalent: 40,
    effectiveEquivalent: 156.25,
    armorThrough: 0.5,
  });
  assert.throws(() =>
    calculateSolidResistance({
      ...base,
      traversedMetres: NaN,
      nominalFloorScale: 0.1,
      minSolidThickness: 5,
    }),
  );
});
test("typed properties inherit from the nearest explicit parent while preserving zero", () => {
  const types = {
    generic: {},
    genericLongRod: { inherit: "generic" },
    child: { inherit: "genericLongRod" },
  };
  assert.deepEqual(
    resolveDamageTypeValue(
      { genericArmorQuality: 0.31 },
      types,
      "genericLongRod",
      "ArmorQuality",
      1,
    ),
    { value: 0.31, source: "genericArmorQuality" },
  );
  assert.deepEqual(
    resolveDamageTypeValue(
      { genericArmorQuality: 0.31, genericLongRodArmorQuality: 0 },
      types,
      "child",
      "ArmorQuality",
      1,
    ),
    { value: 0, source: "genericLongRodArmorQuality" },
  );
  assert.deepEqual(resolveDamageTypeValue({}, types, "genericLongRod", "ArmorQuality", 1), {
    value: 1,
    source: null,
  });
  assert.throws(() => resolveDamageTypeValue({}, types, "missing", "ArmorQuality", 1));
  assert.throws(() =>
    resolveDamageTypeValue(
      {},
      { a: { inherit: "b" }, b: { inherit: "a" } },
      "a",
      "ArmorQuality",
      1,
    ),
  );
});
test("slope branch replaces the geometric equivalent and preserves authored caps", () => {
  const plate = calculatePlateResistance({ ...base, normalCosine: 0.5 });
  assert.equal(plate.effectiveEquivalent, 200);
  assert.equal(applySlopeResistance(plate, 0.5, 1000, 20).effectiveEquivalent, 200);
  assert.equal(applySlopeResistance(plate, 0.5, 150, 20).effectiveEquivalent, 150);
  assert.equal(applySlopeResistance(plate, 0, 1e6, 20).effectiveEquivalent, 2000);
  assert.throws(() => applySlopeResistance(plate, NaN, 1000, 20));
});
