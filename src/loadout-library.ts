import type { LoadoutPlan } from "./loadouts";
import type { LoadoutShare } from "./loadout-shares";

/** Private names, document IDs, timestamps and station array order do not identify equipment. */
export const loadoutConfigurationKey = (plan: LoadoutPlan) =>
  JSON.stringify([
    plan.country,
    plan.vehicleId,
    plan.sourceHash,
    plan.preset,
    [...plan.mounts]
      .sort((a, b) => a.station.localeCompare(b.station))
      .map((mount) => [mount.station, mount.option]),
  ]);

export function loadoutLibrary(saved: LoadoutPlan[], shares: LoadoutShare[]) {
  // Keep private copies distinct even if their equipment is identical. Old posts
  // without a source ID can only be linked to a unique matching configuration.
  const rows = saved.map((plan) => ({ plan, saved: true, recommendations: [] as LoadoutShare[] }));
  const bySource = new Map(rows.map((row) => [row.plan.id, row]));
  const byConfig = new Map<string, (typeof rows)[number] | null>();
  for (const row of rows) {
    const key = loadoutConfigurationKey(row.plan);
    byConfig.set(key, byConfig.has(key) ? null : row);
  }
  for (const share of shares) {
    if (!share.listed) continue;
    const key = loadoutConfigurationKey(share.plan);
    const row = share.sourcePlanId ? bySource.get(share.sourcePlanId) : byConfig.get(key);
    if (row && !row.recommendations.length && loadoutConfigurationKey(row.plan) === key)
      row.recommendations.push(share);
    else rows.push({ plan: share.plan, saved: false, recommendations: [share] });
  }
  return rows;
}
