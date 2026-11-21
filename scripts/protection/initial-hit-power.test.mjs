import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeHitPower } from "../../previews/protection-result/hit-power.mjs";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/native-initial-hit-power.json", import.meta.url)));
test("initial cached hit power matches 40 original instruction cases", () => {
  for (const { expected, ...input } of fixture.cases)
    assert.equal(initializeHitPower({ ...input, table: fixture.table }), expected);
});
test("hit-power initialization preserves override precedence and rejects missing evidence", () => {
  const input = { mass: 4.3, horizontal: 1000, vertical: -500, override: 0, table: fixture.table };
  assert.equal(initializeHitPower(input), initializeHitPower({ ...input, vertical: 500 }));
  assert.equal(initializeHitPower({ ...input, override: 100, table: undefined }), 100);
  assert.throws(() => initializeHitPower({ ...input, table: undefined }));
});
