import assert from "node:assert/strict";
import { requiredRankRows, validateTreeRows, expandRankRows } from "./tree-row-layout.mjs";
const rank = { rank: "VI", rows: 3, research: [{ id: "new", row: 3 }], special: [] };
assert.throws(() => validateTreeRows({ ranks: [rank] }), /overflow/);
assert.equal(expandRankRows(rank).rows, 4);
rank.special.push({ id: "special", row: 5 });
assert.equal(requiredRankRows(rank), 6);
assert.equal(expandRankRows(rank).rows, 6);
rank.rows = 8;
assert.equal(expandRankRows(rank).rows, 8, "Preserve reserved empty rows");
validateTreeRows({ ranks: [rank] });
for (const row of [-1, NaN, 0.5, Infinity])
  assert.throws(() => requiredRankRows({ rank: "I", research: [{ id: "invalid", row }], special: [] }), /Invalid/);
console.log("Tree rows verified: research/special bounds, reserved rows and invalid coordinates.");
