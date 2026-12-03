import { drawHitEffects, drawKillEffect } from "./damage-effects.mjs";

// Symbolic IDs adapt source probabilities to checked draw arithmetic. They do
// not describe the client's compiled effect identifiers or selection rules.
const ids = Object.freeze({ fire: 0, expl: 1, full_expl: 2, nothing: 4 });
function matches(record, type, types) {
  const ancestry = new Set();
  for (let current = type; current && !ancestry.has(current); current = types?.[current]?.inherit) ancestry.add(current);
  return (!record.damageType?.length || record.damageType.some(t => ancestry.has(t))) &&
    (!record.notDamageType?.length || !record.notDamageType.some(t => ancestry.has(t)));
}
export function selectConfiguredEffect(records, type, damage, killed = false, types = {}) {
  const candidates = (records ?? []).filter(record => matches(record, type, types) &&
    (killed || (Number.isFinite(record.damage) && damage > record.damage)));
  candidates.sort((a, b) => (Number.isFinite(b.damage) ? b.damage : -1) - (Number.isFinite(a.damage) ? a.damage : -1)
    || Number(!!b.damageType?.length) - Number(!!a.damageType?.length));
  return candidates[0] ?? null;
}
export function configuredDamageEffects({ configuration, type, damage, killed, seed, fireMultiplier = 1, types = {} }) {
  if (!configuration || configuration.missing?.length) return { seed, fire: false, explosion: false, fullExplosion: false, evaluated: false };
  const hit = selectConfiguredEffect(configuration.hits, type, damage, false, types);
  const kill = killed ? selectConfiguredEffect(configuration.kills, type, damage, true, types) : null;
  let mask = 0;
  if (hit) {
    const effects = Object.entries(hit).filter(([key, chance]) => key !== "nothing" && Object.hasOwn(ids, key) && Number.isFinite(chance))
      .map(([key, chance]) => ({ id: ids[key], chance: Math.max(0, Math.min(1, chance * (key === "fire" ? fireMultiplier : 1))) }));
    ({ seed, mask } = drawHitEffects({ effects, seed, mask, reportFlag: 1 }));
  }
  if (kill) {
    let cumulative = 0;
    const entries = Object.entries(kill).filter(([key, chance]) => Object.hasOwn(ids, key) && Number.isFinite(chance) && chance >= 0)
      .map(([key, chance]) => [ids[key], cumulative += chance]);
    ({ seed, mask } = drawKillEffect({ entries, seed, mask, reportFlag: 1 }));
  }
  return { seed, fire: !!(mask & 1), explosion: !!(mask & 2), fullExplosion: !!(mask & 4),
    evaluated: true, hitSource: hit?.source ?? null, killSource: kill?.source ?? null,
    basis: "source-probabilities-local-effect-selection" };
}
