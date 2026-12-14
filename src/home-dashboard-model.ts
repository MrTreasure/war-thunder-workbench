import type { VehicleTileUnit } from "./VehicleTile";
import type { SaleVehicle } from "./sale-calendar-model";
import homeNames from "../data/home-vehicle-names.json";
import bootstrap from "./generated/bootstrap.json";
import { validLineups } from "./lineups";
import { validLoadoutPlans } from "./loadouts";
import { normalizeSaleWatch, saleWatchKey } from "./sale-watch-storage";
import { vehicleDisplayName } from "./vehicle-display-name";
import { object, integer, strings } from "./validation";

export const HOME_SUMMARY_LIMIT = 4;

/** Summaries read saved documents, never country packages or official player queries. */
export function homeDashboardSummary(documents: Record<string, unknown>) {
  const plans: {
    key: string;
    country: string;
    category: string;
    targetId: string;
    targetName: string | null;
    targetProgress: number;
    researchedIds: string[];
  }[] = [];
  const cart = documents["wt-workbench-cart-v1"];
  const savedNames = new Map<string, string>();
  if (Array.isArray(cart)) {
    for (const item of cart) {
      if (!object(item) || !Array.isArray(item.lines)) continue;
      for (const line of item.lines) {
        if (
          object(line) &&
          typeof line.unitId === "string" &&
          typeof line.name === "string" &&
          line.name.trim() &&
          typeof line.country === "string" &&
          typeof line.category === "string"
        ) {
          savedNames.set(
            `${line.country}:${line.category}:${line.unitId}`,
            vehicleDisplayName(line.name),
          );
        }
      }
    }
  }
  const lineups: { country: string; id: string; name: string; vehicles: number }[] = [];
  for (const [key, value] of Object.entries(documents)) {
    const match = /^wt-planner-v1:([^:]+):([^:]+)$/.exec(key);
    if (
      match &&
      Object.hasOwn(bootstrap.categories, match[1]) &&
      Object.hasOwn(bootstrap.countries, match[2]) &&
      object(value) &&
      typeof value.target === "string" &&
      value.target &&
      integer(value.progress) &&
      strings(value.owned) &&
      strings(value.pins) &&
      strings(value.banned)
    ) {
      const translated = (
        homeNames.vehicles as Record<string, { country: string; category: string; name: string }>
      )[value.target];
      const localizedName =
        translated?.country === match[2] && translated.category === match[1]
          ? vehicleDisplayName(translated.name)
          : null;
      plans.push({
        key,
        country: match[2],
        category: match[1],
        targetId: value.target,
        targetProgress: value.progress,
        researchedIds: [...value.owned],
        targetName:
          localizedName ||
          (typeof value.targetName === "string" && value.targetName.trim()
            ? vehicleDisplayName(value.targetName)
            : savedNames.get(`${match[2]}:${match[1]}:${value.target}`) || null),
      });
    }
    const country = key.startsWith("wt-lineups-v1:") ? key.slice("wt-lineups-v1:".length) : "";
    if (
      Object.hasOwn(bootstrap.countries, country) &&
      validLineups(value, bootstrap.lineup.maxSlots)
    ) {
      lineups.push(
        ...value.map((row) => ({
          country,
          id: row.id,
          name: row.name,
          vehicles: row.slots.filter(Boolean).length,
        })),
      );
    }
  }
  const loadouts = documents["wt-loadouts-v1"];
  return {
    plans,
    lineups,
    loadouts: validLoadoutPlans(loadouts)
      ? [...loadouts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      : [],
    watches: normalizeSaleWatch(documents[saleWatchKey]),
  };
}

/** Purchase snapshots retain their saved quotes; cards use canonical presentation facts. */
export function homeWatchPresentation(watch: SaleVehicle) {
  const entry = (
    homeNames.vehicles as Record<
      string,
      {
        country: string;
        category: string;
        name: string;
        card?: VehicleTileUnit;
        flag?: { id: string; name: string; url: string };
      }
    >
  )[watch.id];
  if (entry?.country === watch.country && entry.category === watch.category && entry.card)
    return { unit: entry.card, flag: entry.flag, known: true };
  return {
    unit: {
      id: watch.id,
      name: entry?.name || watch.name,
      rank: watch.rank,
      imageUrl: watch.image,
    },
    flag: undefined,
    known: false,
  };
}

type HomeVehicleEntry = {
  country: string;
  category: string;
  name: string;
  canonicalId: string;
  parentId: string | null;
  research: boolean;
  card?: VehicleTileUnit;
  flag?: { id: string; name: string; url: string };
};
const homeVehicleEntries = homeNames.vehicles as Record<string, HomeVehicleEntry>;
export function homeVehiclePresentation(id: string) {
  return homeVehicleEntries[id] || null;
}
export function homeResearchPrerequisites(targetId: string) {
  const target = homeVehicleEntries[targetId];
  if (!target) return null;
  let current = homeVehicleEntries[target.canonicalId];
  const path: string[] = [],
    visited = new Set([target.canonicalId]);
  while (current?.parentId) {
    if (visited.has(current.parentId)) return null;
    visited.add(current.parentId);
    const next = homeVehicleEntries[current.parentId];
    if (!next) return null;
    if (!next.research) break;
    path.unshift(next.canonicalId);
    current = next;
  }
  return path;
}
export function homeCanonicalOwned(ownedIds: Iterable<string>) {
  return new Set([...ownedIds].map((id) => homeVehicleEntries[id]?.canonicalId || id));
}
export function homeResearchStatus(targetId: string, ownedIds: Iterable<string> | null) {
  if (ownedIds === null) return { state: "garage-required" as const, remaining: null };
  const target = homeVehicleEntries[targetId];
  if (!target) return { state: "unknown" as const, remaining: null };
  const owned = homeCanonicalOwned(ownedIds);
  if (owned.has(target.canonicalId)) return { state: "owned" as const, remaining: 0 };
  const path = homeResearchPrerequisites(targetId);
  if (path === null) return { state: "unknown" as const, remaining: null };
  const remaining = path.filter((id) => !owned.has(id)).length;
  return { state: remaining ? ("prerequisites" as const) : ("researching" as const), remaining };
}

/** Whole-route RP completion includes the target and verified partial investments. */
export function homeResearchProgress(
  targetId: string,
  ownedIds: Iterable<string> | null,
  progressById: ReadonlyMap<string, number | null> = new Map(),
) {
  if (ownedIds === null) return null;
  const target = homeVehicleEntries[targetId];
  const path = homeResearchPrerequisites(targetId);
  if (!target || path === null) return null;
  const owned = homeCanonicalOwned(ownedIds);
  const route = [...new Set([...path, target.canonicalId])];
  const progress = homeCanonicalProgress(progressById);
  const totalPoints = homeResearchRemainingPoints(targetId, []);
  const remaining = homeResearchRemainingPoints(targetId, owned, progress);
  if (totalPoints === null || remaining === null) return null;
  const completed = route.filter((id) => {
    const rp = homeVehicleEntries[id]?.card?.rp;
    return owned.has(id) || (rp != null && (progress.get(id) ?? 0) >= rp);
  }).length;
  return {
    completed,
    total: route.length,
    percent: totalPoints ? Math.floor(((totalPoints - remaining) * 100) / totalPoints) : 100,
  };
}

function homeCanonicalProgress(progressById: ReadonlyMap<string, number | null>) {
  const progress = new Map<string, number>();
  for (const [id, rp] of progressById) {
    if (rp == null || !Number.isSafeInteger(rp) || rp < 0) continue;
    const canonical = homeVehicleEntries[id]?.canonicalId || id;
    progress.set(canonical, Math.max(progress.get(canonical) || 0, rp));
  }
  return progress;
}

/** Baseline subtracts researched vehicles; verified Gaijin progress adds partial deductions. */
export function homeResearchRemainingPoints(
  targetId: string,
  ownedIds: Iterable<string> | null,
  progressById: ReadonlyMap<string, number | null> = new Map(),
) {
  if (ownedIds === null) return null;
  const target = homeVehicleEntries[targetId];
  if (!target) return null;
  const owned = homeCanonicalOwned(ownedIds);
  if (owned.has(target.canonicalId)) return 0;
  const path = homeResearchPrerequisites(targetId);
  if (path === null) return null;
  const progress = homeCanonicalProgress(progressById);
  let total = 0;
  for (const id of new Set([...path, target.canonicalId])) {
    if (owned.has(id)) continue;
    const rp = homeVehicleEntries[id]?.card?.rp;
    if (rp == null || !Number.isSafeInteger(rp) || rp < 0) return null;
    total += Math.max(0, rp - (progress.get(id) || 0));
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
