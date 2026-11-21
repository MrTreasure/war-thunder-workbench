import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  compileTracePattern,
  traceRayOrigins,
} from "../../previews/protection-result/trace-pattern.mjs";
import { compileCollision } from "../../previews/protection-result/geometry.mjs";
import { shellPenetration } from "../../previews/protection-result/ballistics.mjs";
const data = JSON.parse(
  await readFile(new URL("../../data/protection-analysis.json", import.meta.url), "utf8"),
);
const profile = JSON.parse(
  await readFile(new URL("../../data/protection-analysis-profile.json", import.meta.url), "utf8"),
);
assert.equal(data.schema, 1);
const garage = JSON.parse(await readFile(new URL("../../data/protection-garage.json", import.meta.url), "utf8"));
assert.equal(garage.basis, "original-local-client-garage-crop");
assert(garage.anchor.length === 3 && garage.anchor.every(Number.isFinite));
assert(Number.isFinite(garage.rotationDegrees));
assert(garage.bytes > 0 && garage.bytes < 25 * 1024 * 1024);
assert(/^[a-f0-9]{64}$/.test(garage.sha256));
assert(garage.uniqueTriangles > 0 && garage.uniqueTriangles < 250000);
assert(garage.textureMaxEdge <= 512);
const reconstruction = JSON.parse(await readFile(new URL("../../data/protection-reconstruction.json", import.meta.url), "utf8"));
const nativeEnergy = JSON.parse(await readFile(new URL("./fixtures/native-initial-hit-power.json", import.meta.url), "utf8"));
assert.equal(reconstruction.schema, 1);
assert.equal(reconstruction.vehicleId, data.vehicleId);
assert.equal(reconstruction.basis, "local-reconstruction-not-native-parity");
assert.deepEqual(reconstruction.energyTable, nativeEnergy.table);
assert(reconstruction.differences.length >= 6);
assert(reconstruction.ammoIds.every(id => data.shells.some(shell => shell.id === id && shell.penetrationTable.length)));
assert(reconstruction.rules.ammoDetonationChance >= 0 && reconstruction.rules.ammoDetonationChance <= 1);
assert(Number.isInteger(reconstruction.rules.minimumCrew) && reconstruction.rules.minimumCrew > 0);
assert.equal(data.vehicleId, profile.vehicleId);
assert.deepEqual(data.display, profile.display);
assert.equal(data.collision.resource, `${profile.model}_collision`);
assert.equal(data.provenance.fullClientParityVerified, false);
const nodes = compileCollision(data.collision.nodes),
  names = new Set(nodes.map((n) => n.name));
assert.equal(new Set(data.shells.map((s) => s.id)).size, data.shells.length);
let supported = 0;
for (const shell of data.shells) {
  assert(Number.isFinite(shell.damageCaliber) && shell.damageCaliber > 0);
  const trace = shell.compiledTracePattern;
  assert(trace && ["projectile-override", "global-preset"].includes(trace.basis));
  traceRayOrigins([0, 0, 0], [1, 0, 0], trace);
  if (shell.tracePattern) {
    assert.equal(trace.basis, "projectile-override");
    assert.deepEqual(trace.points, compileTracePattern(shell.tracePattern));
    assert.equal(
      trace.caliberMm,
      Math.fround(
        shell.tracePattern.caliber > 0
          ? shell.tracePattern.caliber
          : Math.fround(shell.damageCaliber) * 1000,
      ),
    );
  }
  assert(Number.isFinite(shell.maxDistance) && shell.maxDistance >= 2000);
  if (!shell.penetrationTable.length) continue;
  supported++;
  for (const distance of [10, 100, 500, 1000, 2000])
    assert(Number.isFinite(shellPenetration(shell, distance)));
  assert(shell.compiledSlope?.length && shell.compiledRicochet?.length);
  assert.equal(shell.fragmentPreview?.nativeDamageVerified, false);
  assert.equal(shell.fragmentPreview?.basis, "source-preset-geometric-illustration");
  assert(shell.fragmentPreview.sections.length > 0);
}
assert(supported >= 2);
const overlap = [
  data.rules.usedArmorOverlap,
  data.rules.minArmorOverlap,
  data.rules.maxArmorOverlap,
];
assert(overlap.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
assert(overlap[0] <= overlap[1] && overlap[1] <= overlap[2]);
for (const [name, part] of Object.entries(data.parts)) {
  assert(names.has(name));
  assert(part.label);
  assert.equal(typeof part.internal, "boolean");
  assert.equal(typeof part.damageResponse.createSecondaryShatters, "boolean");
  assert.equal(part.damageResponse.finalHpLossVerified, false);
  for (const key of ["kineticMultiplier", "secondaryShatterMultiplier", "restrainDamage", "ricochetDamage"])
    assert(Number.isFinite(part.damageResponse[key]) && part.damageResponse[key] >= 0);
  assert(part.damageResponse.fragmentGateSource);
  assert(["solid", "plate"].includes(part.contactMode));
  assert.equal(
    part.contactMode,
    nodes.find((n) => n.name === name).behavior & 4 ? "solid" : "plate",
  );
  for (const type of ["kinetic", "cumulative"]) {
    const material = part[type];
    for (const key of [
      "thickness",
      "armorQuality",
      "typeQuality",
      "effectiveMax",
      "equivalentMax",
      "minSolidThickness",
      "armorThrough",
    ])
      assert(Number.isFinite(material[key]) && material[key] >= 0, `${name}/${type}/${key}`);
    assert.equal(typeof material.allowRicochet, "boolean");
    assert.equal(typeof material.ignoreSolidDimension, "boolean");
  }
}
for (const source of Object.values(data.provenance.sources)) {
  assert(/^[a-f0-9]{64}$/.test(source.sha256));
  assert(Number.isInteger(source.bytes) && source.bytes > 0);
}
console.log(
  `Protection data: ${nodes.length} collision nodes, ${Object.keys(data.parts).length} mapped parts, ${supported} supported ammunition records.`,
);
