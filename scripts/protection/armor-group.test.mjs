import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aggregateArmorGroup } from "../../previews/protection-result/armor-group.mjs";
const fixture = JSON.parse(readFileSync(new URL("./armor-group-native-fixture.json", import.meta.url)));
const thresholds = { usedArmorOverlap: .1, minArmorOverlap: .3, maxArmorOverlap: .8 };
const contact = (resistance, coverage) => ({ coverage, quality: 1, nominalThickness: resistance,
  pathThickness: resistance, normalEquivalent: resistance, effectiveEquivalent: resistance,
  armorThrough: 1, equivalentMax: 1000, effectiveMax: 1000 });
test("armor aggregation exactly matches nine isolated native groups, including threshold and tie behavior", () => {
  for (const sample of fixture.cases) {
    const actual = aggregateArmorGroup(sample.input.map(([r, w]) => contact(r, w)), thresholds);
    assert.equal(actual.mode, [null, "dominant", "weighted", "coverage"][sample.mode]);
    assert.equal(actual.selected, sample.selected);
    assert.deepEqual(actual.resistance ? Object.values(actual.resistance) : Array(8).fill(0), sample.fields);
  }
});
test("aggregation rejects missing coverage and invalid group inputs", () => {
  assert.throws(() => aggregateArmorGroup([contact(100, 1)], thresholds));
  assert.throws(() => aggregateArmorGroup([contact(100, 1), contact(100, undefined)], thresholds));
  assert.throws(() => aggregateArmorGroup([contact(100, 1), contact(100, 1)], { ...thresholds, maxArmorOverlap: .05 }));
});
