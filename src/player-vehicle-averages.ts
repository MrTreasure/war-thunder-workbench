import type { PlayerVehicle } from "./player-stats-api";

const counter = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function playerVehicleAverages(
  vehicle: Pick<PlayerVehicle, "battles" | "knownKills" | "partialKills">,
  researchPoints: number | null,
  researchBattles: number | null = vehicle.battles,
) {
  const battles = vehicle.battles;
  const average = (value: unknown) =>
    counter(battles) && battles > 0 && counter(value) ? value / battles : null;
  return {
    killsPerBattle: vehicle.partialKills ? null : average(vehicle.knownKills),
    researchPerBattle:
      counter(researchBattles) && researchBattles > 0 && counter(researchPoints)
        ? researchPoints / researchBattles
        : null,
  };
}
