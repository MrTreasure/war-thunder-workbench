import type { Vehicle } from "./models";
import releases from "../data/vehicle-releases.json" with { type: "json" };

const dates: Record<string, string> = releases.vehicles;
export const newVehicleIcon = releases.iconUrl;

export function vehicleRelease(
  unit: Pick<Vehicle, "id" | "release" | "dataminePreview">,
  now = Date.now(),
) {
  const status = unit.release;
  const preview = status ? status.status === "preview" : !!unit.dataminePreview;
  const date = status ? status.date : (unit.dataminePreview?.releaseDate ?? dates[unit.id]);
  const releasedAt = date ? Date.parse(date.replace(" ", "T") + "Z") : NaN;
  const expiresAt = releasedAt + (status?.recentDays ?? releases.recentDays) * 86_400_000;
  return { date, preview, isNew: !preview && releasedAt <= now && now < expiresAt };
}
