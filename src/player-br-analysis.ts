import type { PlayerVehicle, Ratio } from "./player-stats-api";

export type AnalysisVehicle = { vehicle: PlayerVehicle; country: string; br: number | null };
export type BRMetric = "winRate" | "kd" | "kills" | "deaths";
export type BRCell = {
  country: string;
  br: number;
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
    const key = `${row.country}:${row.br}`;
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
      br: rows[0].br!,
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

export function playerStrengths(
  records: AnalysisVehicle[],
  mode: string,
  category: string,
  country: string,
  minimum: number,
  metric: "winRate" | "kd",
) {
  const seen = new Set<string>();
  const candidates = records.filter(({ vehicle: v, country: c }) => {
    if (
      v.mode !== mode ||
      (category !== "all" && v.category !== category) ||
      (country !== "all" && c !== country) ||
      seen.has(v.id)
    )
      return false;
    seen.add(v.id);
    return true;
  });
  const selected = candidates.filter(
    ({ vehicle: v }) =>
      counter(v.battles) &&
      v.battles > 0 &&
      v.battles >= minimum &&
      vehicleAnalysisValue(v, metric) != null,
  );
  const sortedBattles = selected.map(({ vehicle: v }) => v.battles!).sort((a, b) => a - b);
  const middle = Math.floor(sortedBattles.length / 2);
  const usageBoundary = !sortedBattles.length
    ? 0
    : sortedBattles.length % 2
      ? sortedBattles[middle]
      : (sortedBattles[middle - 1] + sortedBattles[middle]) / 2;
  let numerator = 0,
    denominator = 0;
  for (const { vehicle: v } of selected) {
    numerator += metric === "winRate" ? v.wins! : v.knownKills!;
    denominator += metric === "winRate" ? v.battles! : v.deaths!;
  }
  const reference: Ratio = !selected.length
    ? null
    : denominator > 0
      ? (numerator / denominator) * (metric === "winRate" ? 100 : 1)
      : numerator > 0
        ? "∞"
        : null;
  const numeric = (value: Ratio) => (value === "∞" ? Infinity : (value ?? -Infinity));
  const finite = selected
    .map(({ vehicle: v }) => vehicleAnalysisValue(v, metric))
    .filter((v): v is number => typeof v === "number");
  const yMaximum =
    metric === "winRate"
      ? 100
      : Math.max(
          3,
          Math.ceil(Math.max(0, ...finite)),
          typeof reference === "number" ? Math.ceil(reference) : 0,
        );
  const maximumBattles = Math.max(1, ...sortedBattles);
  const points = selected.map((row) => {
    const value = vehicleAnalysisValue(row.vehicle, metric)!;
    const band: "main" | "weak" | "other" =
      row.vehicle.battles! < usageBoundary
        ? "other"
        : numeric(value) >= numeric(reference)
          ? "main"
          : "weak";
    return {
      ...row,
      value,
      band,
      x: row.vehicle.battles! / maximumBattles,
      y: value === "∞" ? -0.12 : 1 - value / yMaximum,
    };
  });
  return {
    points,
    reference,
    usageBoundary,
    maximumBattles,
    yMaximum,
    excluded: candidates.length - selected.length,
  };
}
