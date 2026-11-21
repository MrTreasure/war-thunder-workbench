const f = Math.fround;

// Compiler for the authored ring pattern. Native SIMD sin/cos differs by a few
// float32 ULPs; native point fixtures bound the error independently.
export function compileTracePattern({ circleCount, pointCount }) {
  if (!Number.isInteger(circleCount) || circleCount < 1 || circleCount > 16 ||
    !Number.isInteger(pointCount) || pointCount < 3 || pointCount > 64 ||
    pointCount * circleCount * (circleCount + 1) / 2 > 512)
    throw Error("Invalid trace pattern");
  const points = [];
  for (let ring = 1; ring <= circleCount; ring++) {
    const count = pointCount * ring, step = f(1 / count), radius = f(ring / circleCount);
    for (let i = 0; i < count; i++) {
      const angle = f(f(i * f(2 * Math.PI)) * step);
      points.push([f(f(Math.sin(angle)) * radius), f(f(Math.cos(angle)) * radius)]);
    }
  }
  return points;
}

// Explicit projectile tracePattern overrides the global caliber-band preset.
// Its positive caliber is the trace footprint diameter, not damageCaliber.
export function selectTracePattern(damageCaliber, override, presets) {
  if (!Number.isFinite(damageCaliber) || damageCaliber <= 0 || damageCaliber > 10)
    throw Error("Invalid damage caliber");
  const caliberMm = f(f(damageCaliber) * 1000);
  if (override) {
    if (!Number.isFinite(override.caliber)) throw Error("Invalid trace caliber override");
    return { caliberMm: override.caliber > 0 ? f(override.caliber) : caliberMm,
      points: compileTracePattern(override), basis: "projectile-override" };
  }
  let selected = null, previous = -1;
  for (const preset of presets) {
    if (!Number.isFinite(preset.minCaliber) || preset.minCaliber <= previous)
      throw Error("Trace presets must have ascending caliber thresholds");
    previous = preset.minCaliber;
    if (caliberMm >= f(preset.minCaliber)) selected = preset;
  }
  return { caliberMm, points: selected ? compileTracePattern(selected) : [], basis: "global-preset" };
}

export function traceRayOrigins(origin, direction, pattern) {
  if (origin.length !== 3 || direction.length !== 3 ||
    [...origin, ...direction].some(v => !Number.isFinite(v)) ||
    Math.abs(Math.hypot(...direction) - 1) > 1e-5 ||
    !Number.isFinite(pattern.caliberMm) || pattern.caliberMm <= 0 ||
    pattern.points.some(p => p.length !== 2 || p.some(v => !Number.isFinite(v))))
    throw Error("Invalid multiray inputs");
  const d = direction.map(f), o = origin.map(f);
  let side = [d[2], 0, f(-d[0])];
  if (side[0] === 0 && side[2] === 0) side = [d[1], f(-d[0]), 0];
  const squared = f(f(f(side[2] * side[2]) + f(side[0] * side[0])) + f(side[1] * side[1]));
  const inverse = f(1 / f(Math.sqrt(squared)));
  side = side.map(v => f(v * inverse));
  const up = [
    f(f(d[1] * side[2]) - f(d[2] * side[1])),
    f(f(d[2] * side[0]) - f(d[0] * side[2])),
    f(f(d[0] * side[1]) - f(d[1] * side[0])),
  ];
  const radius = f(f(pattern.caliberMm) * f(.0005));
  return [o, ...pattern.points.map(([x, y]) => o.map((v, i) =>
    f(v + f(f(f(f(x) * side[i]) + f(f(y) * up[i])) * radius))))];
}
