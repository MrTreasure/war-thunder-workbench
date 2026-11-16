import { rankNumber } from "./planner.ts";

/** Preserve the research order within each rank and keep unknown costs unknown. */
export function researchRankGroups<T extends { rank: string; rp: number | null }>(entries: T[]) {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const group = groups.get(entry.rank) || [];
    group.push(entry);
    groups.set(entry.rank, group);
  }
  return [...groups]
    .sort(([a], [b]) => (rankNumber(a) || 99) - (rankNumber(b) || 99))
    .map(([rank, entries]) => ({
      rank,
      entries,
      rp: entries.some((entry) => entry.rp === null)
        ? null
        : entries.reduce((sum, entry) => sum + entry.rp!, 0),
    }));
}
