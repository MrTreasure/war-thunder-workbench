const f = Math.fround;

// Original thin-plate arithmetic after material/type resolution and integrity
// selection. This is not the solid-volume branch or the final hit verdict.
export function calculatePlateResistance({
  thickness,
  armorQuality,
  typeQuality,
  normalCosine,
  equivalentMax,
  effectiveMax,
  angleMultiplierMax,
  integrity,
  armorThrough = 1,
}) {
  for (const value of [
    thickness,
    armorQuality,
    typeQuality,
    equivalentMax,
    effectiveMax,
    angleMultiplierMax,
    integrity,
    armorThrough,
  ]) {
    if (!Number.isFinite(value) || value < 0) throw Error("Invalid plate parameters");
  }
  if (!Number.isFinite(normalCosine) || normalCosine < 0 || normalCosine > 1 || integrity > 1)
    throw Error("Invalid plate state");
  const t = f(thickness),
    fraction = f(integrity);
  const quality = f(f(armorQuality) * f(typeQuality));
  const normalEquivalent = Math.min(f(t * quality), f(equivalentMax));
  const angleMultiplier = Math.min(
    f(1 / Math.max(f(normalCosine), f(9.999999974752427e-7))),
    f(angleMultiplierMax),
  );
  return {
    quality: f(quality * fraction),
    nominalThickness: f(t * fraction),
    pathThickness: f(f(angleMultiplier * t) * fraction),
    normalEquivalent: f(normalEquivalent * fraction),
    effectiveEquivalent: f(
      Math.min(f(angleMultiplier * normalEquivalent), f(effectiveMax)) * fraction,
    ),
    armorThrough: f(f(armorThrough) * fraction),
  };
}

// Solid branch: authored mesh traversal drives resistance. Do not substitute
// a closed object's entry/exit pair for the thin-plate thickness declaration.
export function calculateSolidResistance({
  thickness,
  armorQuality,
  typeQuality,
  normalCosine,
  equivalentMax,
  integrity,
  traversedMetres,
  nominalFloorScale,
  minSolidThickness,
  armorThrough = 1,
}) {
  for (const value of [
    thickness,
    armorQuality,
    typeQuality,
    equivalentMax,
    integrity,
    traversedMetres,
    nominalFloorScale,
    minSolidThickness,
    armorThrough,
  ])
    if (!Number.isFinite(value) || value < 0) throw Error("Invalid solid parameters");
  if (!Number.isFinite(normalCosine) || normalCosine < 0 || normalCosine > 1 || integrity > 1)
    throw Error("Invalid solid state");
  const t = f(thickness),
    fraction = f(integrity),
    quality = f(f(armorQuality) * f(typeQuality));
  const path = f(f(traversedMetres) * f(1000));
  const effective = Math.max(f(f(nominalFloorScale) * t), f(quality * path));
  const normal = Math.min(
    Math.max(f(f(normalCosine) * effective), f(minSolidThickness)),
    f(equivalentMax),
  );
  return {
    quality: f(quality * fraction),
    nominalThickness: f(t * fraction),
    pathThickness: f(path * fraction),
    normalEquivalent: f(normal * fraction),
    effectiveEquivalent: f(effective * fraction),
    armorThrough: f(f(armorThrough) * fraction),
  };
}

// Damage-type inheritance chooses the nearest explicitly authored value.
// Callers must supply the native field default; absence is never guessed here.
export function resolveDamageTypeValue(properties, registry, type, suffix, fallback) {
  const visited = new Set();
  let current = type;
  while (current !== undefined) {
    if (!Object.hasOwn(registry, current) || visited.has(current))
      throw Error("Invalid damage type inheritance");
    visited.add(current);
    const key = current + suffix;
    if (Object.hasOwn(properties, key)) {
      const value = properties[key];
      if (!Number.isFinite(value) || value < 0) throw Error("Invalid damage type property");
      return { value, source: key };
    }
    current = registry[current].inherit;
  }
  if (!Number.isFinite(fallback) || fallback < 0) throw Error("Missing damage type default");
  return { value: fallback, source: null };
}

// Active slope branch replaces the geometric equivalent with the lookup-based
// value; it must not multiply an already angle-corrected equivalent again.
export function applySlopeResistance(resistance, lookupValue, effectiveMax, angleMultiplierMax) {
  for (const value of [
    resistance.normalEquivalent,
    resistance.pathThickness,
    lookupValue,
    effectiveMax,
    angleMultiplierMax,
  ])
    if (!Number.isFinite(value) || value < 0) throw Error("Invalid slope resistance input");
  const reciprocal = Math.max(Math.min(f(lookupValue), 1), f(9.999999974752427e-7));
  const multiplier = Math.min(f(1 / reciprocal), f(angleMultiplierMax));
  return {
    ...resistance,
    pathThickness: f(f(resistance.pathThickness) * multiplier),
    effectiveEquivalent: Math.min(f(f(resistance.normalEquivalent) * multiplier), f(effectiveMax)),
  };
}
