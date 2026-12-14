import { battleRating } from "./battle-rating.ts";
import type { VehicleTileUnit } from "./VehicleTile";

export const trainingRanks = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
export type TrainingPreferences = {
  country: string; category: string; ranks: string[]; search: string;
  sort: "br-desc" | "br-asc" | "name";
  difficulty: string; respawnLocation: "air" | "airfield";
};
const key = "wt-training-filters-v1";
export function readTrainingPreferences(): TrainingPreferences {
  const defaults: TrainingPreferences = {country: "", category: "", ranks: trainingRanks.slice(3), search: "", sort: "br-desc", difficulty: "standard", respawnLocation: "air"};
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (!value || typeof value !== "object") return defaults;
    return {...defaults,
      country: typeof value.country === "string" ? value.country : "",
      category: ["", "aviation", "helicopters"].includes(value.category) ? value.category : "",
      ranks: Array.isArray(value.ranks) ? trainingRanks.filter(rank => value.ranks.includes(rank)) : defaults.ranks,
      search: typeof value.search === "string" ? value.search.slice(0, 200) : "",
      sort: ["br-desc", "br-asc", "name"].includes(value.sort) ? value.sort : defaults.sort,
      difficulty: ["introduction", "standard", "pressure"].includes(value.difficulty) ? value.difficulty : defaults.difficulty,
      respawnLocation: value.respawnLocation === "airfield" ? "airfield" : "air",
    };
  } catch { return defaults; }
}
export function saveTrainingPreferences(patch: Partial<TrainingPreferences>) {
  try { localStorage.setItem(key, JSON.stringify({...readTrainingPreferences(), ...patch})); } catch { /* Storage may be disabled. */ }
}
type SortableAircraft = {id: string; name: string; category?: string; unit: VehicleTileUnit};
export function trainingBattleRating(aircraft: SortableAircraft) {
  return battleRating(aircraft.unit.br?.[aircraft.category === "helicopters" ? "rb" : "trb"]);
}
export function compareTrainingAircraft(a: SortableAircraft, b: SortableAircraft, sort: TrainingPreferences["sort"]) {
  if (sort !== "name") {
    const left = trainingBattleRating(a), right = trainingBattleRating(b);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
    } else if (left !== right) return sort === "br-desc" ? right - left : left - right;
  }
  return a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id);
}
