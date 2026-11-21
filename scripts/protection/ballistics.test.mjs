import { test } from "node:test";
import assert from "node:assert/strict";
import {
  interpolateTable,
  shellPenetration,
  tungstenPenetrationAtSpeed,
  defaultVelocityTable,
  buildTungstenPenetrationTable,
  penetrationShift,
} from "../../previews/protection-result/ballistics.mjs";
test("original sample values are exact and intermediate distances interpolate", () => {
  const points = [
    [10, 393],
    [100, 390],
    [500, 384],
    [1000, 376],
  ];
  assert.equal(interpolateTable(points, 100), 390);
  assert.equal(interpolateTable(points, 750), 380);
  assert.equal(interpolateTable(points, 0), 393);
  assert.equal(interpolateTable(points, 1001), 376);
});
test("formula-only rounds stay unknown and range limits are enforced", () => {
  assert.equal(shellPenetration({ maxDistance: 10000, penetrationTable: [] }, 500), null);
  assert.equal(
    shellPenetration(
      {
        maxDistance: 500,
        penetrationTable: [
          [10, 393],
          [1000, 376],
        ],
      },
      600,
    ),
    null,
  );
});
test("malformed tables and invalid distances cannot generate plausible numbers", () => {
  for (const points of [
    [
      [0, 1],
      [0, 2],
    ],
    [
      [100, 2],
      [10, 1],
    ],
    [[0, NaN]],
    [[0, -1]],
  ])
    assert.throws(() => interpolateTable(points, 0));
  assert.throws(() => interpolateTable([[0, 1]], NaN));
});
test("tungsten velocity branch matches isolated native x86 arithmetic samples", () => {
  const parameters = { workingLengthMm: 360, densityKgM3: 17500, damageCaliberMm: 32 };
  // Synthetic struct inputs executed through the original coefficient block and
  // native expf evaluator; these are not recorded in-game armor-hit outcomes.
  const samples = [
    [500, 2.3062148094177246],
    [1000, 166.56011962890625],
    [1200, 257.56103515625],
    [1400, 334.9867248535156],
    [1640, 408.1081848144531],
    [1800, 446.5877685546875],
  ];
  for (const [speed, expected] of samples)
    assert(Math.abs(tungstenPenetrationAtSpeed(parameters, speed) - expected) < 0.001);
  assert.equal(tungstenPenetrationAtSpeed(parameters, 0), 0);
  assert.throws(() => tungstenPenetrationAtSpeed({ ...parameters, damageCaliberMm: 0 }, 1640));
  assert.throws(() => tungstenPenetrationAtSpeed(parameters, NaN));
});
test("default trajectory reproduces native sampling count and endpoint float values", () => {
  const parameters = {
    muzzleSpeed: 1640,
    mass: 4.300000190734863,
    ballisticCaliber: 0.03200000151991844,
    Cx: 0.305620014667511,
    maxDistance: 10000,
  };
  const rows = defaultVelocityTable(parameters);
  assert.equal(rows.length, 244);
  assert.deepEqual(rows[0], [0, 1640]);
  assert.deepEqual(rows[1], [49.115394592285156, 1637.1798095703125]);
  assert.deepEqual(rows.at(-1), [9979.4375, 1157.5484619140625]);
  assert.throws(() => defaultVelocityTable({ ...parameters, mass: 0 }));
  assert.throws(() => defaultVelocityTable({ ...parameters, Cx: -1 }));
});
test("native table generation samples authored distances and appends its terminal zero", () => {
  const parameters = {
    workingLengthMm: 360,
    densityKgM3: 17500,
    damageCaliberMm: 32,
    muzzleSpeed: 1640,
    mass: 4.300000190734863,
    ballisticCaliber: 0.03200000151991844,
    Cx: 0.305620014667511,
    maxDistance: 10000,
  };
  const table = buildTungstenPenetrationTable(parameters, [10, 100, 500, 1000, 30000]);
  assert.deepEqual(table, [
    [10, 407.9565124511719],
    [100, 406.58868408203125],
    [500, 400.4619140625],
    [1000, 392.6958312988281],
    [30000, 0],
  ]);
  assert.throws(() => buildTungstenPenetrationTable(parameters, [100, 10]));
  assert.throws(() => buildTungstenPenetrationTable(parameters, []));
});
test("remaining penetration converts to native distance shift, including tail and cap branches", () => {
  const points = [
    [10, 393],
    [100, 390],
    [500, 384],
    [1000, 376],
    [2000, 359],
    [10000, 5],
    [20000, 0],
  ];
  const cases = [
    [380, 500, 1, 0, 250],
    [393, 500, 1, 0, -490],
    [394, 500, 1, 0, 0],
    [0, 500, 1, 0, 19500.099609375],
    [0, 500, 1, 25000, 25000],
    [180, 1000, 0.5, 0, 941.176513671875],
    [384, 500, 1, 0, 0],
  ];
  for (const [target, distance, scale, previous, expected] of cases)
    assert.equal(penetrationShift(points, target, distance, scale, previous), expected);
  assert.equal(interpolateTable(points, 500 + penetrationShift(points, 380, 500)), 380);
  assert.throws(() =>
    penetrationShift(
      [
        [0, 1],
        [10, 2],
      ],
      1,
      0,
    ),
  );
});
