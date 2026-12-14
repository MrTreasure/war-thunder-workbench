import releases from "../data/vehicle-releases.json" with { type: "json" };

const dates: Record<string, string> = releases.vehicles;
const previews = new Set(releases.previewIds);
export const newVehicleIcon = releases.iconUrl;

export function vehicleRelease(id: string, now = Date.now()) {
  const date = dates[id];
  const releasedAt = date ? Date.parse(date.replace(" ", "T") + "Z") : NaN;
  const expiresAt = releasedAt + releases.recentDays * 86_400_000;
  const preview = previews.has(id);
  return {
    date,
    preview,
    isNew:
      preview && !Number.isFinite(releasedAt)
        ? true
        : Number.isFinite(releasedAt) && expiresAt > now && (preview || releasedAt <= now),
  };
}
