import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readDistribution } from "../../docs/tank-weakpoints-preview/distribution-patch.mjs";

const codes = ["miss", "penetrated", "stopped", "unknown"];
export function compareDistributionRasters(base, baseValues, detailed, detailedValues) {
  for (const key of ["modelId", "datasetSHA256", "collisionSHA256", "engineSHA256", "ammoSHA256"])
    assert.ok(base[key] && base[key] === detailed[key], `Changed comparison input: ${key}`);
  assert.deepEqual(base.ammo, detailed.ammo, "Changed ammunition conditions");
  assert.equal(base.attacker.id, detailed.attacker.id, "Changed attacker");
  const a = base.sampling, b = detailed.sampling;
  for (const key of ["projection", "bounds", "rayStartXMetres", "direction", "yawDeg", "pitchDeg"])
    assert.deepEqual(a[key], b[key], `Changed sampling projection: ${key}`);
  const factor = b.width / a.width;
  assert.ok(Number.isInteger(factor) && factor > 1 && factor % 2 === 1 && b.height === a.height * factor,
    "The detailed raster must use an odd whole-number multiplier on both axes");
  assert.ok(Math.abs(a.scaleMetresPerSample - b.scaleMetresPerSample * factor) < 1e-10, "Changed physical viewport");
  assert.equal(baseValues.length, a.width * a.height);
  assert.equal(detailedValues.length, b.width * b.height);
  const center = (factor - 1) / 2;
  let changedCenters = 0, cellsWithFinerBoundary = 0;
  const changes = Array.from({ length: 4 }, () => new Uint32Array(4));
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const value = baseValues[y * a.width + x];
    if (detailedValues[(y * factor + center) * b.width + x * factor + center] !== value) changedCenters++;
    let mixed = false;
    for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) {
      const sub = detailedValues[(y * factor + j) * b.width + x * factor + i];
      changes[value][sub]++;
      if (sub !== value) mixed = true;
    }
    if (mixed) cellsWithFinerBoundary++;
  }
  return { modelId: base.modelId, baseline: [a.width, a.height], detailed: [b.width, b.height], factor,
    sharedCenters: baseValues.length, changedCenters, cellsWithFinerBoundary,
    comparedSubpixels: Object.fromEntries(codes.map((label, row) => [label, Object.fromEntries(codes.map((next, col) => [next, changes[row][col]]))])) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [baselineDir, detailedDir, modelId] = process.argv.slice(2);
  if (!detailedDir || !/^[a-z0-9_]+$/.test(modelId || "")) throw Error("Usage: compare-distribution-rasters.mjs <baseline-dir> <detailed-dir> <vehicle-id>");
  const load = async directory => {
    const { records } = JSON.parse(await readFile(join(directory, "manifest.json")));
    const record = records.find(item => item.modelId === modelId);
    assert.ok(record, `No sample for ${modelId} in the requested batch`);
    assert.match(record.image, /^assets\/[a-z0-9_.-]+\.webp$/);
    const bytes = await readFile(join(directory, record.image));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), record.imageSHA256);
    return [record, readDistribution(bytes, record.sampling, record.counts)];
  };
  const [baseline, detailed] = await Promise.all([load(baselineDir), load(detailedDir)]);
  const audit = compareDistributionRasters(...baseline, ...detailed);
  console.log(JSON.stringify(audit, null, 2));
  if (audit.changedCenters) process.exitCode = 1;
}
