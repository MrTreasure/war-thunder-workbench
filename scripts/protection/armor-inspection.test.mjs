import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectionThickness } from "../../previews/protection-result/armor-inspection.mjs";
test("armor inspection reports geometric line-of-sight thickness independent of material multipliers", () => {
  const part = { contactMode: "plate", kinetic: { thickness: 40, armorQuality: 0.5 } };
  assert.equal(inspectionThickness(part, { incidenceDegrees: 0 }).millimetres, 40);
  assert(Math.abs(inspectionThickness(part, { incidenceDegrees: 60 }).millimetres - 80) < 1e-8);
  assert.equal(inspectionThickness(part, { incidenceDegrees: 90 }), null);
  assert.equal(inspectionThickness({ ...part, internal: true }, { incidenceDegrees: 0 }), null);
});
test("solid hover requires actual matching entry and exit rather than nominal plate thickness", () => {
  const part = { contactMode: "solid", kinetic: { thickness: 40, ignoreSolidDimension: false } };
  const hit = { node: "block", incidenceDegrees: 60 };
  assert.equal(inspectionThickness(part, hit), null);
  assert.equal(inspectionThickness(part, hit, [{ node: "block", entry: hit, traversedMetres: null }]), null);
  assert.deepEqual(inspectionThickness(part, hit, [{ node: "block", entry: hit, traversedMetres: 0.12 }]),
    { millimetres: 120, basis: "solid-path" });
});
