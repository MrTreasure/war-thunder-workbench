const f = Math.fround;

function sample(points, value) {
  if (value <= points[0][0]) return points[0][1];
  if (value >= points.at(-1)[0]) return points.at(-1)[1];
  const i = points.findIndex((point) => point[0] >= value);
  const [x0, y0] = points[i - 1],
    [x1, y1] = points[i];
  const t = f(f(value - x0) * f(1 / f(x1 - x0)));
  return f(f(f(y1 - y0) * t) + y0);
}

// Mirrors the original slope loader's angle transform and reciprocal storage.
// BLK duplicate keys may appear as arrays of pairs after JSON decoding.
export function compileSlopePreset(preset) {
  return compileAngularPreset(preset, "slopeEffect", true);
}

export function compileRicochetPreset(preset) {
  return compileAngularPreset(preset, "ricochetProbability", false);
}

function compileAngularPreset(preset, prefix, reciprocal) {
  const tables = Object.values(preset)
    .map((table) => {
      if (!Number.isFinite(table.caliberToArmor) || table.caliberToArmor <= 0)
        throw Error("Invalid caliber-to-armor ratio");
      const pairs = Object.entries(table)
        .filter(([key]) => key.startsWith(prefix))
        .flatMap(([, v]) => (Array.isArray(v?.[0]) ? v : [v]));
      for (const pair of pairs)
        if (
          !Array.isArray(pair) ||
          pair.length !== 2 ||
          !pair.every(Number.isFinite) ||
          pair[0] < 0 ||
          pair[0] > 90 ||
          (reciprocal ? pair[1] < 1 : pair[1] < 0 || pair[1] > 1)
        )
          throw Error("Invalid angular sample");
      pairs.sort((a, b) => a[0] - b[0]);
      if (!pairs.length || pairs.some((p, i) => i && p[0] === pairs[i - 1][0]))
        throw Error("Empty or duplicate slope samples");
      const points = pairs.map(([angle, factor]) => [
        f(Math.cos(f(f(f(angle) * f(-0.01745329238474369)) + f(1.5707963705062866)))),
        reciprocal ? f(1 / f(factor)) : f(factor),
      ]);
      return { ratio: f(table.caliberToArmor), points };
    })
    .sort((a, b) => a.ratio - b.ratio);
  if (!tables.length || tables.some((table, i) => i && table.ratio === tables[i - 1].ratio))
    throw Error("Empty or duplicate slope tables");
  return tables;
}

// This is the lookup result, not a complete armor/ricochet decision.
export function evaluateSlopeTable(tables, caliberToArmor, normalCosine) {
  if (
    !Number.isFinite(caliberToArmor) ||
    caliberToArmor <= 0 ||
    !Number.isFinite(normalCosine) ||
    normalCosine < 0 ||
    normalCosine > 1
  )
    throw Error("Invalid slope lookup");
  if (!tables.length) throw Error("Missing slope table");
  const ratio = f(caliberToArmor),
    cosine = f(normalCosine);
  const results = tables.map((table) => [table.ratio, sample(table.points, cosine)]);
  return sample(results, ratio);
}
