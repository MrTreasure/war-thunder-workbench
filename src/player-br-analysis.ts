import type { PlayerVehicle, Ratio } from "./player-stats-api";

export type AnalysisVehicle = { vehicle: PlayerVehicle; country: string; br: number | null };
export type BRCell = {
  country: string;
  br: number;
  vehicles: PlayerVehicle[];
  winRate: number | null;
  kd: Ratio;
  battles: number;
  winVehicles: number;
  kdVehicles: number;
};
const counter = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Aggregate counters, never rounded percentages or per-vehicle K/D ratios. */
export function playerBRAnalysis(records: AnalysisVehicle[], mode: string, category: string) {
  const groups = new Map<string, AnalysisVehicle[]>();
  const seen = new Set<string>();
  let unmatched = 0;
  for (const row of records) {
    const v = row.vehicle;
    if (v.mode !== mode || (category !== "all" && v.category !== category)) continue;
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    if (!row.country || row.br == null || !Number.isFinite(row.br) || row.br < 1 || row.br > 30) {
      unmatched++;
      continue;
    }
    const key = `${row.country}:${row.br}`;
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  const cells: BRCell[] = [];
  for (const rows of groups.values()) {
    let wins = 0,
      battles = 0,
      kills = 0,
      deaths = 0,
      winVehicles = 0,
      kdVehicles = 0;
    for (const { vehicle: v } of rows) {
      if (counter(v.battles) && v.battles > 0 && counter(v.wins) && v.wins <= v.battles) {
        wins += v.wins;
        battles += v.battles;
        winVehicles++;
      }
      if (!v.partialKills && counter(v.knownKills) && counter(v.deaths)) {
        kills += v.knownKills;
        deaths += v.deaths;
        kdVehicles++;
      }
    }
    cells.push({
      country: rows[0].country,
      br: rows[0].br!,
      vehicles: rows
        .map((r) => r.vehicle)
        .sort((a, b) => (b.battles ?? -1) - (a.battles ?? -1) || a.id.localeCompare(b.id)),
      winRate: battles > 0 ? (wins / battles) * 100 : null,
      kd: !kdVehicles ? null : deaths > 0 ? kills / deaths : kills > 0 ? "∞" : null,
      battles,
      winVehicles,
      kdVehicles,
    });
  }
  return { cells, unmatched, brs: [...new Set(cells.map((c) => c.br))].sort((a, b) => a - b) };
}

export function heatLevel(value: Ratio, metric: "winRate" | "kd") {
  if (value == null) return null;
  const n = value === "∞" ? 1 : metric === "winRate" ? value / 100 : value / 3;
  return Math.round(Math.max(0, Math.min(1, n)) * 6);
}
