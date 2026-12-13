import catalog from "../data/map-heatmap-alignments.json" with { type: "json" };
import { projectHeatmapImage } from "./map-heatmap-projection.ts";

type Confirmation = {
  mode: "full-map" | "datamine-bounds";
  imageSha256: string;
  configurationCommit: string | null;
  configurationSha256: string | null;
  sourceBounds: number[][] | null;
  targetBounds: number[][];
  confirmedAt: string | null;
  confirmationBasis: string;
};

export function confirmedHeatmapPlacement(
  mapId: string,
  imageSha256: string | undefined,
  source: { commit?: string; sha256?: string } | null | undefined,
  sourceBounds: unknown,
  targetBounds: unknown,
): Confirmation | null {
  const entry = (catalog.maps as Record<string, Confirmation>)[mapId];
  if (
    !entry ||
    !imageSha256 ||
    entry.imageSha256 !== imageSha256 ||
    projectHeatmapImage(entry.targetBounds, targetBounds).status !== "known"
  )
    return null;
  if (entry.mode === "full-map") return entry;
  if (
    entry.mode !== "datamine-bounds" ||
    entry.configurationCommit !== source?.commit ||
    entry.configurationSha256 !== source?.sha256 ||
    projectHeatmapImage(entry.sourceBounds, sourceBounds).status !== "known"
  )
    return null;
  return entry;
}
