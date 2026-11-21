import assert from "node:assert/strict";
import { test } from "node:test";
import { compareDistributionRasters } from "./compare-distribution-rasters.mjs";
import { distributionPortraitMask } from "../../docs/tank-weakpoints-preview/distribution-patch.mjs";

const fixture = {
  modelId: "fixture", datasetSHA256: "dataset", collisionSHA256: "collision", engineSHA256: "engine", ammoSHA256: "shell",
  ammo: { id: "shell", distanceM: 500 }, attacker: { id: "attacker" },
  sampling: { width: 2, height: 2, projection: "orthographic", bounds: [[-1, 1], [0, 1], [-2, 2]],
    rayStartXMetres: 10, direction: [-1, 0, 0], yawDeg: 0, pitchDeg: 0, scaleMetresPerSample: 3 },
};
function expansion() {
  const base = [0, 1, 2, 3];
  const detailed = structuredClone(fixture);
  Object.assign(detailed.sampling, { width: 6, height: 6, scaleMetresPerSample: 1, nativeGrid: true });
  const values = Uint8Array.from({ length: 36 }, (_, i) => base[(i % 6 >= 3 ? 1 : 0) + (i >= 18 ? 2 : 0)]);
  return { base, detailed, values };
}

test("nested raster check separates finer boundaries from center drift", () => {
  const { base, detailed, values } = expansion();
  values[5] = 3;
  let result = compareDistributionRasters(fixture, base, detailed, values);
  assert.equal(result.changedCenters, 0);
  assert.equal(result.cellsWithFinerBoundary, 1);
  assert.equal(result.comparedSubpixels.penetrated.unknown, 1);
  values[10] = 2;
  result = compareDistributionRasters(fixture, base, detailed, values);
  assert.equal(result.changedCenters, 1);
});

test("raster check rejects a different attacker, ammunition distance or framing", () => {
  const { base, detailed, values } = expansion();
  for (const [key, newValue] of [
    ["attacker", { id: "different" }], ["ammo", { ...detailed.ammo, distanceM: 100 }],
    ["sampling", { ...detailed.sampling, scaleMetresPerSample: 1.5 }],
  ]) assert.throws(() => compareDistributionRasters(fixture, base, { ...detailed, [key]: newValue }, values), /Changed/);
});

test("full-resolution portrait tint neither omits passing cells nor colors unresolved cells", () => {
  const { detailed, values } = expansion();
  detailed.modelId = "cn_ztz_88a";
  const { marked, mask, lower } = distributionPortraitMask(detailed, values);
  assert.equal(marked, 9);
  assert.equal(lower, null);
  assert.deepEqual(mask, values.map(code => code === 1 ? 255 : 0));
});
