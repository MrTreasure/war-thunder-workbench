import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculatePartHealthReduction } from "../../previews/protection-result/engine/part-health.mjs";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/native-part-health.json", import.meta.url)));

test("part health candidate matches 112 isolated native instruction cases", () => {
  for (const { expected, ...input } of fixture.cases)
    assert.deepEqual(calculatePartHealthReduction(input), expected, JSON.stringify(input));
});

test("repeated resolved damage accumulates with native quantization", () => {
  let healthUnits = 65535;
  for (let shot = 0; shot < 3; shot++)
    ({ healthUnits } = calculatePartHealthReduction({ healthUnits, maxHp: 100, damage: 25 }));
  assert.equal(healthUnits, 16383);
  assert.equal(calculatePartHealthReduction({ healthUnits, maxHp: 100, damage: 25 }).healthUnits, 0);
  assert.throws(() => calculatePartHealthReduction({ healthUnits: 65535, damage: 25 }));
  assert.throws(() => calculatePartHealthReduction({ healthUnits: 65535, maxHp: 100, damage: -1 }));
});
