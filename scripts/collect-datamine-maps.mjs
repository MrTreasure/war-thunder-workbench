import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchDatamineJSON, validateDatamineCommit } from "./datamine-source.mjs";
import heatmapCatalog from "../data/map-heatmaps.json" with { type: "json" };
import { confirmedHeatmapPlacement } from "../src/map-heatmap-alignment.ts";
import {
  HEATMAP_BOUNDS_TOLERANCE_M,
  isHeatmapWorldBounds,
  projectHeatmapImage,
} from "../src/map-heatmap-projection.ts";

export const parserVersion = "datamine-map-projection-v1";

function finitePair(value, positive = false) {
  return Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n) && (!positive || n > 0))
    ? value
    : null;
}

export function normalizeDatamineMap(mapId, canonical, data, source) {
  const tankMapCoord0 = finitePair(data.tankMapCoord0);
  const tankMapCoord1 = finitePair(data.tankMapCoord1);
  const candidate = [tankMapCoord0, tankMapCoord1];
  const textureBounds = isHeatmapWorldBounds(candidate) ? candidate : null;
  const canonicalBounds = isHeatmapWorldBounds(canonical?.bounds) ? canonical.bounds : null;
  const projection = projectHeatmapImage(textureBounds, canonicalBounds);
  const confirmation = confirmedHeatmapPlacement(
    mapId,
    heatmapCatalog.maps[mapId]?.sha256,
    source,
    textureBounds,
    canonicalBounds,
  );
  return {
    mapId,
    status: projection.status,
    reason: projection.reason,
    configurationComparison:
      projection.status === "known"
        ? "matching"
        : projection.status === "mismatch"
          ? "different"
          : "unavailable",
    comparisonToleranceM: HEATMAP_BOUNDS_TOLERANCE_M,
    canonicalBounds,
    textureBounds,
    tankMapCoord0,
    tankMapCoord1,
    tankGridSteps: finitePair(data.tankGridSteps, true),
    heatmapAlignment: {
      visuallyConfirmed: confirmation !== null,
      confirmationBasis: confirmation?.confirmationBasis ?? null,
      placement: confirmation?.mode ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
      pngSha256: confirmation?.imageSha256 ?? null,
      pngWorldBounds: null,
      pngGameVersion: null,
    },
    source,
  };
}

export async function collectDatamineMaps(options) {
  const commit = validateDatamineCommit(options.commit);
  const ground = JSON.parse(
    await readFile(new URL("../data/ground-maps.json", import.meta.url), "utf8"),
  );
  const heatmaps = JSON.parse(
    await readFile(new URL("../data/map-heatmaps.json", import.meta.url), "utf8"),
  );
  const maps = {};
  for (const mapId of Object.keys(heatmaps.maps).sort()) {
    if (!/^[a-z0-9_-]+$/.test(mapId)) throw new Error(`Invalid map ID: ${mapId}`);
    const path = `aces.vromfs.bin_u/levels/${mapId}.blkx`;
    const canonical = ground.maps.find((map) => map.id === mapId);
    try {
      const { data, source } = await fetchDatamineJSON(path, { ...options, commit, parserVersion });
      maps[mapId] = normalizeDatamineMap(mapId, canonical, data, source);
    } catch (error) {
      if ((error.status ?? error.statusCode) !== 404) throw error;
      maps[mapId] = {
        ...normalizeDatamineMap(mapId, canonical, {}, null),
        reason: "level-not-found",
        missingSource: {
          repository: "gszabi99/War-Thunder-Datamine",
          commit,
          path,
          url: `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${commit}/${path}`,
          checkedAt: new Date().toISOString(),
          httpStatus: 404,
          sha256: null,
          bytes: null,
          parserVersion,
        },
      };
    }
    console.log(
      `${mapId}: ${maps[mapId].status}${maps[mapId].reason ? ` (${maps[mapId].reason})` : ""}`,
    );
  }
  const result = {
    schemaVersion: 1,
    repository: "gszabi99/War-Thunder-Datamine",
    commit,
    parserVersion,
    coordinateSystem: "world-xz-positive-z-up",
    maps,
  };
  await writeFile(
    options.output ?? new URL("../data/map-datamine-projections.json", import.meta.url),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({
    options: {
      help: { type: "boolean", short: "h", default: false },
      commit: { type: "string" },
      "cache-dir": { type: "string", default: "artifacts/private-datamine-cache" },
      proxy: { type: "string" },
      offline: { type: "boolean", default: false },
      output: { type: "string" },
    },
  });
  if (values.help) {
    console.log(`Usage: node --experimental-strip-types scripts/collect-datamine-maps.mjs --commit <full-sha> [options]

Options:
  --commit <full-sha>  Required full Datamine commit SHA
  --cache-dir <path>  Source cache (default: artifacts/private-datamine-cache)
  --proxy <url>       Local HTTP proxy (or WT_DATAMINE_PROXY)
  --offline           Read verified cached sources only
  --output <path>     Output file (default: data/map-datamine-projections.json)
  --help, -h          Show help without reading sources or making requests`);
  } else {
    if (!values.commit) throw new Error("Explicit --commit is required");
    await collectDatamineMaps({
      commit: values.commit,
      cacheDir: values["cache-dir"],
      proxy: values.proxy,
      offline: values.offline,
      output: values.output,
    });
  }
}
