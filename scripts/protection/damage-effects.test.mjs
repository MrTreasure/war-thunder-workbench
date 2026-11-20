import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectDamageEffectRule, drawHitEffects, drawKillEffect } from "../../previews/protection-result/engine/damage-effects.mjs";
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
test("180 native effect-rule selections preserve strict thresholds and typed fallback precedence", () => {
  const data = fixture("native-effect-selection");
  for (const row of data.cases) assert.equal(selectDamageEffectRule(data.rules, row.event), row.selected, JSON.stringify(row));
});
test("30 native hit-effect draws preserve 64-bit mixing, independent chances and optional module draws", () => {
  const data = fixture("native-effect-random");
  for (const row of data.cases) assert.deepEqual(drawHitEffects({
    effects: data.effects, seed: row.seed, multipliers: row.multipliers,
    mask: 0x80000000, reportFlag: 0x23, moduleChance: row.extra ? Math.fround(0.4) : null,
  }), row.expected, JSON.stringify(row));
});
test("170 native kill-effect draws preserve empty-table advancement and exclusive CDF selection", () => {
  const data = fixture("native-kill-selection");
  for (const row of data.cases) assert.deepEqual(drawKillEffect({ ...row, reportFlag: 3 }), row.expected, JSON.stringify(row));
});
test("nothing preserves kill outputs while a failed hit draw clears its report flag", () => {
  assert.deepEqual(drawKillEffect({ entries: [[4, 1]], seed: 0, mask: 8, flag: 7, reportFlag: 3 }),
    { seed: 0x9e3779b9, mask: 8, flag: 7 });
  assert.deepEqual(drawHitEffects({ effects: [], seed: 0, mask: 8, flag: 7, reportFlag: 3 }),
    { seed: 0, mask: 8, flag: 0 });
});
test("effect inputs reject missing runtime probabilities and malformed compiled records", () => {
  assert.throws(() => drawKillEffect({ entries: [[1, 1], [2, 0]], seed: 0, reportFlag: 1 }));
  assert.throws(() => drawHitEffects({ effects: [{ id: 1 }], seed: 0, reportFlag: 1 }));
  assert.throws(() => drawHitEffects({ effects: [], seed: -1, reportFlag: 1 }));
  assert.throws(() => selectDamageEffectRule([{ kind: 0, state: 0, threshold: 0, bits: 64, words: [] }],
    { kind: 0, state: 0, type: 1, damage: 1 }));
});
