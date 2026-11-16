import type { PlayerVehicle, Ratio } from "./player-stats-api";

export type AnalysisVehicle = { vehicle: PlayerVehicle; country: string; br: number | null };
export type BRMetric = "winRate" | "kd" | "kills" | "deaths";
export type BRCell = {
  country: string;
  /** Inclusive displayed BR interval; each vehicle belongs to one interval. */
  br: number;
  brEnd: number;
  vehicles: PlayerVehicle[];
  winRate: number | null;
  kd: Ratio;
  kills: number | null;
  deaths: number | null;
  battles: number;
  winVehicles: number;
  kdVehicles: number;
  killsVehicles: number;
  deathsVehicles: number;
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
    const tenth = Math.round(row.br * 10);
    if (Math.abs(tenth - row.br * 10) > 1e-7 || ![0, 3, 7].includes(tenth % 10)) {
      unmatched++;
      continue;
    }
    const key = `${row.country}:${Math.floor(row.br)}`;
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  const cells: BRCell[] = [];
  for (const rows of groups.values()) {
    let wins = 0,
      winBattles = 0,
      battles = 0,
      kdKills = 0,
      kdDeaths = 0,
      kills = 0,
      deaths = 0,
      winVehicles = 0,
      kdVehicles = 0,
      killsVehicles = 0,
      deathsVehicles = 0;
    for (const { vehicle: v } of rows) {
      if (counter(v.battles)) battles += v.battles;
      if (counter(v.battles) && v.battles > 0 && counter(v.wins) && v.wins <= v.battles) {
        wins += v.wins;
        winBattles += v.battles;
        winVehicles++;
      }
      if (!v.partialKills && counter(v.knownKills)) {
        kills += v.knownKills;
        killsVehicles++;
      }
      if (counter(v.deaths)) {
        deaths += v.deaths;
        deathsVehicles++;
      }
      if (!v.partialKills && counter(v.knownKills) && counter(v.deaths)) {
        kdKills += v.knownKills;
        kdDeaths += v.deaths;
        kdVehicles++;
      }
    }
    cells.push({
      country: rows[0].country,
      br: Math.floor(rows[0].br!),
      brEnd: Number((Math.floor(rows[0].br!) + 0.7).toFixed(1)),
      vehicles: rows
        .map((r) => r.vehicle)
        .sort((a, b) => (b.battles ?? -1) - (a.battles ?? -1) || a.id.localeCompare(b.id)),
      winRate: winBattles > 0 ? (wins / winBattles) * 100 : null,
      kd: !kdVehicles ? null : kdDeaths > 0 ? kdKills / kdDeaths : kdKills > 0 ? "∞" : null,
      kills: killsVehicles ? kills : null,
      deaths: deathsVehicles ? deaths : null,
      battles,
      winVehicles,
      kdVehicles,
      killsVehicles,
      deathsVehicles,
    });
  }
  return { cells, unmatched, brs: [...new Set(cells.map((c) => c.br))].sort((a, b) => a - b) };
}

export function heatLevel(value: Ratio, metric: BRMetric, maximum = 3) {
  if (value == null) return null;
  const n =
    value === "∞"
      ? 1
      : metric === "winRate"
        ? value / 100
        : metric === "kd"
          ? value / 3
          : maximum > 0
            ? value / maximum
            : 0;
  const level = Math.round(Math.max(0, Math.min(1, n)) * 6);
  return metric === "deaths" ? 6 - level : level;
}

export function vehicleAnalysisValue(v: PlayerVehicle, metric: "winRate" | "kd"): Ratio {
  if (metric === "winRate")
    return counter(v.battles) && v.battles > 0 && counter(v.wins) && v.wins <= v.battles
      ? (v.wins / v.battles) * 100
      : null;
  if (v.partialKills || !counter(v.knownKills) || !counter(v.deaths)) return null;
  return v.deaths > 0 ? v.knownKills / v.deaths : v.knownKills > 0 ? "∞" : null;
}
