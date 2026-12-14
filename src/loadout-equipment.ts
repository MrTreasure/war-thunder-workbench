import registry from "../data/loadout-equipment.json" with { type: "json" };
import history from "../data/loadout-equipment-history.json" with { type: "json" };
import type { WikiWeaponParameter } from "./models";

/** A similarly named device on a different aircraft/revision is not a match. */
export function loadoutEquipmentEntry(vehicleId: string, name: string, sourceHash: string) {
  const entry = registry.entries.find(
    (entry) =>
      entry.vehicleId === vehicleId &&
      entry.loadoutHash === sourceHash &&
      entry.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  if (entry) return { ...entry, commit: registry.commit };
  const historical = history.entries.find(
    (entry) =>
      entry.vehicleId === vehicleId &&
      entry.loadoutHash === sourceHash &&
      entry.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  return historical
    ? {
        ...historical,
        commit: historical.sourceCommit,
        sourcePath: historical.sources.find((source) => source.path.includes("/equipment/"))!.path,
      }
    : undefined;
}
export function loadoutEquipmentParameters(
  vehicleId: string,
  name: string,
  sourceHash: string,
  existing: readonly WikiWeaponParameter[] = [],
) {
  const present = new Set(existing.map((field) => field.id));
  return (loadoutEquipmentEntry(vehicleId, name, sourceHash)?.fields || []).filter(
    (field) => !present.has(field.id),
  );
}
