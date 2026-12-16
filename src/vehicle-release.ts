import releases from "../data/vehicle-releases.json" with { type: "json" };
import confirmations from "../data/vehicle-release-confirmations.json" with { type: "json" };

const dates: Record<string, string> = releases.vehicles;
const previews = new Set(releases.previewIds);
const confirmed = new Set(confirmations.vehicles.map((vehicle) => vehicle.id));
export const newVehicleIcon = releases.iconUrl;

export function vehicleRelease(id: string, now = Date.now()) {
  const released = confirmed.has(id);
  const date = dates[id] || (released ? `${confirmations.announcedAt} 00:00:00` : undefined);
  const releasedAt = date ? Date.parse(date.replace(" ", "T") + "Z") : NaN;
  const expiresAt = releasedAt + releases.recentDays * 86_400_000;
  const preview = previews.has(id) && !released;
  return {
    date,
    preview,
    isNew:
      preview && !Number.isFinite(releasedAt)
        ? true
        : Number.isFinite(releasedAt) && expiresAt > now && (preview || releasedAt <= now),
  };
}
