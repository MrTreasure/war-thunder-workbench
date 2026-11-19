import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupRayContacts } from "../../previews/protection-result/multiray-group.mjs";
const fixture = JSON.parse(
  readFileSync(new URL("./multiray-group-native-fixture.json", import.meta.url)),
);
const f = Math.fround;
test("100 native grouping probes preserve layers, coverage, RMS traversal, angles and ordering", () => {
  for (const sample of fixture.cases) {
    const rows = sample.input.map(([part, distance, ray, cosine = 1, traversal = 0]) => ({
      part,
      distance,
      ray,
      cosine,
      traversal,
      exit: f(distance + traversal),
    }));
    const actual = groupRayContacts(rows, sample.rayCount, sample.caliber);
    assert.equal(actual.length, sample.output.length, sample.name);
    actual.forEach((row, i) => {
      const { index, normalIndex, memberIndices, ray, ...values } = row;
      const { ray: expectedRay, ...expected } = sample.output[i];
      assert.deepEqual(values, expected, sample.name);
      assert(memberIndices.includes(index));
      assert(memberIndices.includes(normalIndex));
      if (ray !== expectedRay) {
        // Native distance-only sort is unstable. The web path chooses a stable
        // representative for equivalent peripheral hits; it cannot replace a
        // centre hit or change the selected geometry/normal/traversal.
        assert.notEqual(ray, 0);
        assert.notEqual(expectedRay, 0);
        const source = rows[index];
        assert(
          rows.some(
            (r) =>
              r.part === source.part &&
              r.ray === expectedRay &&
              f(r.distance) === f(source.distance) &&
              f(r.cosine) === f(source.cosine) &&
              f(r.traversal) === f(source.traversal),
          ),
        );
      }
    });
  }
});
test("grouping rejects incomplete contacts and impossible ray indices", () => {
  assert.throws(() => groupRayContacts([{ part: 1, ray: 0, distance: 1 }], 19, 10));
  assert.throws(() =>
    groupRayContacts([{ part: 1, ray: 19, distance: 1, exit: 1, cosine: 1, traversal: 0 }], 19, 10),
  );
});
