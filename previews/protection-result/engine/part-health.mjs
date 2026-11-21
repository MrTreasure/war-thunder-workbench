const float = Math.fround;

export function calculatePartHealthReduction({ healthUnits, maxHp, damage }) {
  if (!Number.isInteger(healthUnits) || healthUnits < 0 || healthUnits > 65535)
    throw new RangeError("Invalid normalized part health");
  if (!Number.isFinite(maxHp) || !Number.isFinite(float(maxHp)) || float(maxHp) <= float(4e-19))
    throw new RangeError("Missing or invalid runtime maximum HP");
  if (!Number.isFinite(damage) || damage < 0 || !Number.isFinite(float(damage)))
    throw new RangeError("Invalid resolved damage");
  const fraction = float(float(damage) / float(maxHp));
  const damageUnits = fraction >= 1 ? 65535 : Math.ceil(float(Math.max(0, fraction) * 65535));
  return { damageUnits, healthUnits: Math.max(0, healthUnits - damageUnits) };
}
