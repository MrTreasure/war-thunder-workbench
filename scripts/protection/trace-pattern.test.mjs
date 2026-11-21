import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileTracePattern, selectTracePattern, traceRayOrigins } from "../../previews/protection-result/trace-pattern.mjs";
const fixture = JSON.parse(readFileSync(new URL("./trace-pattern-native-fixture.json", import.meta.url)));
test("five authored ring patterns match isolated native SIMD output within 3e-7", () => {
  for (const pattern of fixture.patterns.patterns) {
    const points = compileTracePattern(pattern);
    assert.equal(points.length, pattern.points.length);
    points.forEach((p, i) => p.forEach((v, j) => assert(Math.abs(v - pattern.points[i][j]) < 3e-7)));
  }
});
test("world offsets exactly match native bases, including both vertical directions", () => {
  for (const sample of fixture.offsets.cases) {
    const points = [[0,1],[1,0],[0,-1],[-1,0]];
    const rays = traceRayOrigins(sample.origin, sample.direction, { caliberMm: 32, points });
    assert.deepEqual(rays[0], sample.origin);
    assert.deepEqual(rays.slice(1), sample.origins);
  }
});
test("projectile override selects 19 total rays with 10 mm footprint rather than 32 mm damage caliber", () => {
  const pattern = selectTracePattern(.032, { caliber: 10, circleCount: 2, pointCount: 6 }, []);
  assert.equal(pattern.caliberMm, 10);
  assert.equal(traceRayOrigins([0,0,0], [1,0,0], pattern).length, 19);
  assert.equal(pattern.basis, "projectile-override");
  assert.equal(selectTracePattern(.032, null, fixture.patterns.patterns).points.length, 4);
  assert.equal(selectTracePattern(.035, null, fixture.patterns.patterns).points.length, 6);
  assert.equal(selectTracePattern(.005, null, fixture.patterns.patterns).points.length, 0);
});
test("invalid patterns and nonunit directions cannot silently generate trace rays", () => {
  assert.throws(() => compileTracePattern({ circleCount: 0, pointCount: 6 }));
  assert.throws(() => selectTracePattern(.032, { circleCount: 2, pointCount: 6 }, []));
  assert.throws(() => traceRayOrigins([0,0,0], [0,0,0], { caliberMm: 10, points: [] }));
});
