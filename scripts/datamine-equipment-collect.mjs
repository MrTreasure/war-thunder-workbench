import { fetchDatamineSource } from "./datamine-equipment-source.mjs";
import { readFile } from "node:fs/promises";
export const commit = "5359b9a676cdc6ac6b055a26423a4291d198210b";
export const gameVersion = "2.62.0.27";
export const parserVersion = "datamine-equipment-v1";
export const root = "aces.vromfs.bin_u/gamedata/";
export const cacheDir = new URL("../artifacts/private-datamine-cache/", import.meta.url).pathname;
export const equipmentOption = (o) =>
  /pod|mercury|litening|pave spike|pave tack|atl[ií]s|damocles|sniper|tiald|pdlct|kopyo|kopio|hod/i.test(
    o.name || "",
  ) && !/gun|cannon|machine|rocket|missile|bomb|torpedo/i.test(o.name || "");
export function configPath(value) {
  return typeof value === "string" && /^gamedata\//i.test(value)
    ? `aces.vromfs.bin_u/${value.toLowerCase().replace(/\.blk$/, ".blkx")}`
    : null;
}
export function walk(value, fn, path = "$") {
  if (!value || typeof value !== "object") return;
  fn(value, path);
  for (const [key, child] of Object.entries(value))
    walk(child, fn, `${path}[${JSON.stringify(key)}]`);
}
export function localOptionsFromArgs() {
  const result = {};
  for (const [flag, key] of [
    ["--snapshot-cache", "snapshotCacheDir"],
    ["--cache-dir", "sourceCacheDir"],
  ]) {
    const i = process.argv.indexOf(flag);
    if (i < 0) continue;
    if (!process.argv[i + 1] || process.argv[i + 1].startsWith("--"))
      throw new Error(`Missing directory for ${flag}`);
    result[key] = process.argv[i + 1];
  }
  return result;
}
export async function collect({
  offline = true,
  onProgress = () => {},
  sourceCacheDir,
  snapshotCacheDir,
} = {}) {
  const options = {
    commit,
    parserVersion,
    cacheDir: sourceCacheDir || process.env.WT_DATAMINE_CACHE_DIR || cacheDir,
    snapshotCacheDir,
    offline,
    proxy: process.env.WT_DATAMINE_PROXY,
  };
  const records = new Map();
  async function get(path, extra = {}) {
    if (records.has(path)) return records.get(path);
    let r;
    try {
      r = await fetchDatamineSource(path, { ...options, ...extra });
    } catch (error) {
      error.message = `${error.status === 404 ? "SOURCE_404" : error.status === 403 || error.status === 429 ? "ACCESS_STOP" : "NETWORK_OR_CACHE_GAP"}: ${error.message}`;
      throw error;
    }
    records.set(path, r);
    onProgress(path);
    return r;
  }
  const version = (await get("version")).body.toString().trim();
  if (version !== gameVersion) throw new Error(`Pinned version mismatch: ${version}`);
  for (const n of ["units_weaponry", "units_modifications"])
    await get(`lang.vromfs.bin_u/lang/${n}.csv`);
  const directory = `${root}weapons/equipment`;
  const index = await get("_directory/equipment.json", { directory });
  const entries = JSON.parse(index.body);
  if (
    !Array.isArray(entries) ||
    entries.some((x) => x.type !== "file" || !x.path.startsWith(`${directory}/`))
  )
    throw new Error("Unexpected equipment directory structure");
  for (const entry of entries) if (entry.path.endsWith(".blkx")) await get(entry.path);
  const details = JSON.parse(
    await readFile(new URL("../data/vehicle-details.json", import.meta.url), "utf8"),
  );
  const candidateIds = new Set(
    Object.entries(details.vehicles)
      .filter(([, v]) => (v.loadouts?.compatibility || []).some(equipmentOption))
      .map(([id]) => id),
  );
  candidateIds.add("su_25t");
  candidateIds.add("su_25tm");
  const missing = [];
  for (const id of [...candidateIds].sort()) {
    const path = `${root}flightmodels/${id}.blkx`;
    try {
      await get(path);
    } catch (error) {
      if (error.status === 404) {
        missing.push({
          vehicleId: id,
          sourcePath: path,
          reason: "flightmodel-not-found",
          httpStatus: 404,
        });
        continue;
      }
      throw error;
    }
  }
  const references = new Set();
  for (const [path, r] of records)
    if (path.endsWith(".blkx"))
      walk(JSON.parse(r.body), (obj) => {
        for (const v of Object.values(obj)) {
          const p = configPath(v);
          if (p && /\/(sensors|weapons\/equipment)\//.test(p)) references.add(p);
        }
      });
  // Recursively retain equipment FOV and sensor dependencies.
  for (const path of references) {
    let r;
    try {
      r = await get(path);
    } catch (error) {
      if (error.status === 404) {
        missing.push({ sourcePath: path, reason: "referenced-source-http-404", httpStatus: 404 });
        continue;
      }
      throw error;
    }
    walk(JSON.parse(r.body), (obj) => {
      for (const v of Object.values(obj)) {
        const p = configPath(v);
        if (p && /\/(sensors|weapons\/equipment)\//.test(p)) references.add(p);
      }
    });
  }
  return {
    records,
    details,
    missing,
    directoryEntries: entries.filter((x) => x.path.endsWith(".blkx")).map((x) => x.path),
  };
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = await collect({
    ...localOptionsFromArgs(),
    offline: !process.argv.includes("--fetch-missing"),
    onProgress: (p) => console.log(p),
  });
  console.log(
    JSON.stringify({
      sources: r.records.size,
      equipment: r.directoryEntries.length,
      missing: r.missing,
    }),
  );
}
