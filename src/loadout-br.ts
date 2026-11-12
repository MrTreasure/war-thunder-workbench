import registry from "../data/loadout-br-rules.json" with { type: "json" };

type Rule = {
  category: string;
  baseRanks: Partial<Record<string, number>>;
  triggers: { modificationId: string; label: string; delta: number; weaponNames: string[] }[];
  knownWeaponNames: string[];
};
const rules: Record<string, Rule> = registry.vehicles;
const normalize = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^\s*\d+\s*[×x]\s*/, "")
    .replace(/^\s*[\d,.]+\s*(?:kg|lb|mm)\s+/, "")
    .replace(
      /\b(?:air-to-air|air-to-ground|air-to-surface|sidewinder|sparrow|hellfire(?: ii)?|maverick|hobos)\b/g,
      "",
    )
    .replace(/\b(missiles?|rockets?|bombs?|guided|unguided)\b/g, "")
    .replace(/[\s‐‑–—-]/g, "")
    .trim();
export const rankToBr = (rank: number) => Math.round((1 + rank / 3) * 10) / 10;

/** Minimum selectable BR that permits the selected weapons, not a live account's chosen BR. */
export function loadoutBattleRating(vehicleId: string, weapons: { name: string; count: number }[]) {
  const rule = rules[vehicleId];
  if (!rule) return null;
  const selected = weapons
    .filter((w) => w.count > 0)
    .map((w) => ({ ...w, key: normalize(w.name) }));
  const triggers = rule.triggers.filter((t) =>
    t.weaponNames.some((alias) => selected.some((w) => w.key === normalize(alias))),
  );
  const known = new Set(
    [...rule.knownWeaponNames, ...rule.triggers.flatMap((t) => t.weaponNames)].map(normalize),
  );
  const unresolved = selected.filter((w) => !known.has(w.key)).map((w) => w.name);
  const delta = Math.max(0, ...triggers.map((t) => t.delta));
  const modes = Object.fromEntries(
    Object.entries(rule.baseRanks).map(([mode, rank]) => [
      mode,
      {
        base: rankToBr(rank!),
        calculated: unresolved.length ? null : rankToBr(rank! + delta),
      },
    ]),
  );
  return {
    baseRanks: rule.baseRanks,
    modes,
    delta,
    triggers,
    unresolved,
    category: rule.category,
    source: registry.source,
    version: registry.version,
  };
}
