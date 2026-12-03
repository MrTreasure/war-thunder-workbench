const positive = value => Number.isFinite(value) && value > 0;
const table = value => Array.isArray(value) && value.length > 1 && value.every((row, i) =>
  Array.isArray(row) && row.length === 2 && row.every(Number.isFinite) && row.every(v => v >= 0) &&
  (!i || row[0] > value[i - 1][0]));

export function ammunitionSupport(data, shell) {
  const pathMissing = [];
  if (!shell) pathMissing.push("unknown-ammunition");
  if (!table(shell?.penetrationTable)) pathMissing.push("penetration-table");
  if (!shell?.compiledSlope?.length) pathMissing.push("slope-preset");
  if (!positive(shell?.damageCaliber)) pathMissing.push("damage-caliber");
  const damageMissing = [...pathMissing];
  if (!/^(?:ap|apc|apbc|apcbc|apcr|apds|apfsds|aphe|aphebc|apc_he|apcbc_he)(?:$|_)/i.test(shell?.type ?? ""))
    damageMissing.push("kinetic-mechanism");
  if (shell?.ballisticModel !== "DEFAULT") damageMissing.push("default-ballistics");
  for (const key of ["mass", "muzzleSpeed", "ballisticCaliber", "maxDistance"])
    if (!positive(shell?.[key])) damageMissing.push(key);
  if (!Number.isFinite(shell?.Cx) || shell.Cx < 0) damageMissing.push("drag-coefficient");
  if (!table(shell?.damageModel?.energyTable)) damageMissing.push("kinetic-energy-table");
  if (!shell?.damageModel) damageMissing.push("projectile-damage-model");
  if (shell?.damageModel?.mechanism === "unsupported") damageMissing.push("kinetic-mechanism");
  if (shell?.damageModel?.damageCaliber < shell?.damageModel?.caliber && !table(shell.damageModel.subcaliberMassTable))
    damageMissing.push("subcaliber-mass-table");
  if (!shell?.damageModel?.damageType) damageMissing.push("kinetic-damage-type");
  if (!Object.values(data.parts).some(part => part.internal && positive(part.baseHp)))
    damageMissing.push("target-part-health");
  const fragments = shell?.damageModel?.fragments;
  const fragmentMissing = [];
  if (!fragments?.sections?.length) fragmentMissing.push("secondary-shatter-preset");
  if (fragments?.sections?.some(s => !Array.isArray(s?.angles) || s.angles.length !== 2 ||
      s.angles.some(a => !Number.isFinite(a) || a < 0 || a > 90) || s.angles[0] > s.angles[1] ||
      !Number.isInteger(s.shatter?.count) || s.shatter.count < 0 || !positive(s.shatter.distance) ||
      ["damage", "penetration"].some(k => !Array.isArray(s.shatter[k]) || s.shatter[k].length !== 2 || s.shatter[k].some(v => !Number.isFinite(v) || v < 0))))
    fragmentMissing.push("fragment-sections-fixed-count");
  if (!["count", "penetration", "damage"].every(key => table(fragments?.remainingPenetration?.[key])) || !table(fragments?.caliberThickness))
    fragmentMissing.push("shatter-scaling-curves");
  if (!Number.isFinite(fragments?.minShatterAngle) || fragments.minShatterAngle < 0 || fragments.minShatterAngle > 90)
    fragmentMissing.push("fragment-min-angle");
  if (Object.values(data.parts).some(part => !part.secondaryShatter)) fragmentMissing.push("secondary-shatter-materials");
  const effectsMissing = Object.values(data.parts).some(part => part.internal && (!part.damageEffects || part.damageEffects.missing?.length))
    ? ["target-damage-effects"] : [];
  const explosive = /he/i.test(shell?.type ?? "") || (shell?.nativeParameters?.explosiveMass ?? 0) > 0;
  const limitations = ["local-reconstruction-not-native-parity"];
  if (explosive) limitations.push("explosive-payload-not-simulated");
  if (fragmentMissing.length) limitations.push("secondary-shatter-unavailable");
  if (effectsMissing.length) limitations.push("configured-effects-unavailable");
  return {
    ammoId: shell?.id ?? null,
    path: { supported: pathMissing.length === 0, missing: pathMissing },
    damage: { supported: damageMissing.length === 0, mode: explosive ? "kinetic-body-only" : "kinetic",
      missing: [...new Set(damageMissing)], limitations },
    fragments: { supported: damageMissing.length === 0 && fragmentMissing.length === 0, missing: fragmentMissing },
    effects: { supported: damageMissing.length === 0 && effectsMissing.length === 0, missing: effectsMissing },
  };
}
