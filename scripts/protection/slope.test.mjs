import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compileSlopePreset,
  compileRicochetPreset,
  evaluateSlopeTable,
} from "../../previews/protection-result/slope.mjs";

test("compiled angular coordinates and reciprocal samples match isolated native lookup", () => {
  const table = compileSlopePreset({
    t1: {
      caliberToArmor: 1,
      slopeEffect0: [0, 20],
      slopeEffect10: [10, 5.300000190734863],
      slopeEffect20: [20, 2.4000000953674316],
      slopeEffect30: [30, 1.7300000190734863],
      slopeEffect40: [40, 1.5499999523162842],
      slopeEffect50: [
        [50, 1.3049999475479126],
        [80, 1.0149999856948853],
      ],
      slopeEffect60: [60, 1.184999942779541],
      slopeEffect70: [70, 1.0640000104904175],
      slopeEffect90: [90, 1],
    },
  });
  assert.equal(table[0].points.length, 10);
  const native = [
    [0, 1],
    [15, 0.9662322402000427],
    [30, 0.8438819050788879],
    [45, 0.7083666324615479],
    [60, 0.5780346989631653],
    [75, 0.30400657653808594],
    [80, 0.18867933750152588],
    [89, 0.06393790990114212],
  ];
  for (const [angle, expected] of native)
    assert.equal(evaluateSlopeTable(table, 1, Math.cos((angle * Math.PI) / 180)), expected);
});

test("caliber ratio interpolates independently and clamps outside the authored range", () => {
  const tables = compileSlopePreset({
    a: { caliberToArmor: 1, slopeEffect0: [0, 2], slopeEffect90: [90, 2] },
    b: { caliberToArmor: 2, slopeEffect0: [0, 4], slopeEffect90: [90, 4] },
  });
  assert.equal(evaluateSlopeTable(tables, 1.5, 0.6), 0.375);
  assert.equal(evaluateSlopeTable(tables, 0.1, 0.6), 0.5);
  assert.equal(evaluateSlopeTable(tables, 3, 0.6), 0.25);
});

test("missing, duplicate and invalid samples fail rather than inventing protection", () => {
  assert.throws(() => compileSlopePreset({}));
  assert.throws(() => compileSlopePreset({ a: { caliberToArmor: 1, slopeEffect0: [0, 0.5] } }));
  assert.throws(() =>
    compileSlopePreset({
      a: {
        caliberToArmor: 1,
        slopeEffect0: [
          [0, 1],
          [0, 2],
        ],
      },
    }),
  );
  const table = compileSlopePreset({ a: { caliberToArmor: 1, slopeEffect0: [0, 1] } });
  assert.throws(() => evaluateSlopeTable(table, 0, 0.5));
  assert.throws(() => evaluateSlopeTable(table, 1, NaN));
});
test("ricochet stores probabilities directly and reads angle values rather than key names", () => {
  const table = compileRicochetPreset({
    t1: {
      caliberToArmor: 1,
      ricochetProbability0deg: [0, 1],
      ricochetProbability18deg: [10, 0.5],
      ricochetProbability90deg: [90, 0],
    },
  });
  // Native cosf(pi/2) is slightly negative, so a zero-cosine query interpolates.
  assert(Math.abs(evaluateSlopeTable(table, 1, 0) - 1) < 1e-6);
  assert.equal(evaluateSlopeTable(table, 1, 1), 0);
  assert(Math.abs(evaluateSlopeTable(table, 1, Math.cos((80 * Math.PI) / 180)) - 0.5) < 1e-6);
  assert.throws(() =>
    compileRicochetPreset({ t1: { caliberToArmor: 1, ricochetProbability0deg: [0, 2] } }),
  );
});
