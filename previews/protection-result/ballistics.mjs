// Mirrors the verified table interpolation branch of calc_armor_penetration.
// Formula-generated tables and downstream armor interaction remain separate.
export function interpolateTable(points, distance) {
  if (!Number.isFinite(distance) || distance < 0) throw Error("Invalid distance");
  if (!Array.isArray(points) || !points.length) return null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !p.every(Number.isFinite) ||
      p[0] < 0 ||
      p[1] < 0 ||
      (i && p[0] <= points[i - 1][0])
    )
      throw Error("Invalid penetration table");
  }
  if (distance <= points[0][0]) return Math.fround(points[0][1]);
  if (distance >= points.at(-1)[0]) return Math.fround(points.at(-1)[1]);
  const upper = points.findIndex((point) => point[0] >= distance);
  if (upper === 0 || points[upper][0] === distance) return points[upper][1];
  const [x0, y0] = points[upper - 1],
    [x1, y1] = points[upper];
  const f = Math.fround;
  const fraction = f(f(f(distance) - f(x0)) * f(1 / f(f(x1) - f(x0))));
  return f(f(f(f(y1) - f(y0)) * fraction) + f(y0));
}

export function shellPenetration(shell, distance) {
  if (!Number.isFinite(distance) || distance < 0 || distance > shell.maxDistance) return null;
  // The table belongs to this precise round. Never borrow a neighbouring round.
  return interpolateTable(shell.penetrationTable, distance);
}

// Verified against isolated native coefficient and velocity-evaluation blocks.
// Input is impact velocity, NOT muzzle velocity at an arbitrary firing distance.
// This function deliberately does not implement drag, slope or armor interaction.
export function tungstenPenetrationAtSpeed(
  { workingLengthMm, densityKgM3, damageCaliberMm },
  speedMetresPerSecond,
) {
  for (const value of [workingLengthMm, densityKgM3, damageCaliberMm]) {
    if (!Number.isFinite(value) || value <= 0) throw Error("Invalid penetrator parameters");
  }
  if (!Number.isFinite(speedMetresPerSecond) || speedMetresPerSecond < 0)
    throw Error("Invalid impact speed");
  if (speedMetresPerSecond === 0) return 0;
  const f = Math.fround;
  const length = f(workingLengthMm),
    density = f(densityKgM3),
    diameter = f(damageCaliberMm);
  const aspect = f(f(f(0.06560000032186508) * length) / diameter);
  const denominator = f(Math.tanh(f(aspect + f(0.28299999237060547))));
  const materialScale = f(
    f(f(Math.sqrt(f(f(0.0001273885281989351) * density))) * length) * f(0.9940000176429749),
  );
  const coefficientA = f(materialScale / denominator);
  const coefficientB = f(f(-24965.201171875) / density);
  const speedKm = f(f(speedMetresPerSecond) * f(0.0010000000474974513));
  const exponent = f(coefficientB / f(speedKm * speedKm));
  const result = f(coefficientA * f(Math.exp(exponent)));
  if (!Number.isFinite(result)) throw Error("Unsupported numerical range");
  return result;
}

// Native default ballistic sampler, horizontal launch at sea level.
// Other ballistic model enums and launch conditions require separate branches.
export function defaultVelocityTable({ muzzleSpeed, mass, ballisticCaliber, Cx, maxDistance }) {
  for (const value of [muzzleSpeed, mass, ballisticCaliber, maxDistance])
    if (!Number.isFinite(value) || value <= 0) throw Error("Invalid ballistic parameters");
  if (!Number.isFinite(Cx) || Cx < 0) throw Error("Invalid drag coefficient");
  const f = Math.fround,
    dt = f(0.029999999329447746);
  const areaMass = f(
    (f(f(ballisticCaliber) * f(ballisticCaliber)) * f(0.7853981852531433)) / f(mass),
  );
  const density = f(f(f(18300) * f(1.225000023841858)) / f(18300));
  const drag = f(f(f(f(Cx) * f(-0.5)) * areaMass) * density);
  const gravityStep = f(f(9.8100004196167) * dt);
  let vx = f(muzzleSpeed),
    vy = 0,
    x = 0,
    y = 0,
    previousY = 0,
    path = 0;
  const rows = [];
  for (let i = 0; i <= 999; i++) {
    const speed = f(Math.sqrt(f(f(vx * vx) + f(vy * vy))));
    rows.push([x, speed]);
    const loss = f(f(speed * dt) * drag),
      denominator = f(1 - loss);
    const factor = Math.abs(denominator) > 4e-19 ? f(f(loss / denominator) + 1) : 1;
    vx = f(vx * factor);
    vy = f(f(vy * factor) - gravityStep);
    const dx = f(vx * dt);
    y = f(y + f(vy * dt));
    const dy = f(y - previousY);
    path = f(path + f(Math.sqrt(f(f(dx * dx) + f(dy * dy)))));
    if (path > maxDistance) break;
    x = f(x + dx);
    previousY = y;
  }
  return rows;
}

export function buildTungstenPenetrationTable(parameters, distances) {
  if (
    !Array.isArray(distances) ||
    distances.length < 2 ||
    !distances.every((v, i) => Number.isFinite(v) && v >= 0 && (!i || v > distances[i - 1]))
  )
    throw Error("Invalid native sampling distances");
  const velocities = defaultVelocityTable(parameters);
  const rows = distances
    .slice(0, -1)
    .map((distance) => [
      Math.fround(distance),
      tungstenPenetrationAtSpeed(parameters, interpolateTable(velocities, distance)),
    ]);
  rows.push([Math.fround(distances.at(-1)), 0]);
  return rows;
}

// Native inverse penetration-table lookup: converts remaining capability to a
// distance offset for subsequent contacts. It does not decide armor damage.
export function penetrationShift(
  points,
  residualPenetration,
  distance,
  multiplier = 1,
  previousShift = 0,
) {
  interpolateTable(points, 0);
  if (!points?.length) throw Error("Missing penetration table");
  for (const value of [residualPenetration, distance, multiplier, previousShift])
    if (!Number.isFinite(value) || value < 0) throw Error("Invalid residual penetration");
  if (points.some((point, i) => i && point[1] > points[i - 1][1]))
    throw Error("Unsupported increasing penetration table");
  const f = Math.fround,
    target = f(residualPenetration),
    scale = f(multiplier),
    travel = f(distance);
  if (f(target - f(f(points[0][1]) * scale)) > f(0.001)) return 0;
  if (target <= f(f(points.at(-1)[1]) * scale))
    return Math.max(f(f(f(0.1) - travel) + f(points.at(-1)[0])), f(previousShift));
  for (let i = points.length - 2; i >= 0; i--) {
    const high = f(f(points[i][1]) * scale),
      low = f(f(points[i + 1][1]) * scale);
    if (target > high) continue;
    const xLow = f(points[i + 1][0]),
      xHigh = f(points[i][0]);
    if (target <= low) return f(xLow - travel);
    if (target >= high) return f(xHigh - travel);
    const delta = f(high - low);
    const value = Math.abs(delta) > 4e-19 ? f(f(f(target - low) * f(xHigh - xLow)) / delta) : 0;
    return f(f(xLow + value) - travel);
  }
  return f(previousShift);
}
