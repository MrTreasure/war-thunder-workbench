import { readDatamineSource, listGitDirectory } from "./datamine-equipment-source.mjs";
import { readFile } from "node:fs/promises";
export const commit = "5359b9a676cdc6ac6b055a26423a4291d198210b";
export const gameVersion = "2.62.0.27";
export const parserVersion = "datamine-equipment-v1";
export const root = "aces.vromfs.bin_u/gamedata/";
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
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--repository") {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw new Error("--repository requires a directory");
      result.repositoryPath = args[++i];
    } else if (!["--offline", "--check"].includes(args[i]))
      throw new Error(`Unsupported argument: ${args[i]}; use --repository <Git repository>`);
  }
  return result;
}
export async function collect({
  onProgress = () => {},
  repositoryPath = process.env.WT_DATAMINE_REPOSITORY,
} = {}) {
  if (!repositoryPath) throw new Error("Provide --repository or WT_DATAMINE_REPOSITORY.");
  const options = { commit, parserVersion, repositoryPath };
  const records = new Map();
  async function get(path, extra = {}) {
    if (records.has(path)) return records.get(path);
    const r = await readDatamineSource(path, { ...options, ...extra });
    records.set(path, r);
    onProgress(path);
    return r;
  }
  const version = (await get("version")).body.toString().trim();
  if (version !== gameVersion) throw new Error(`Pinned version mismatch: ${version}`);
  for (const n of ["units_weaponry", "units_modifications"])
    await get(`lang.vromfs.bin_u/lang/${n}.csv`);
  const directory = `${root}weapons/equipment`;
  const { entries, provenance: directoryProof } = await listGitDirectory({
    repositoryPath,
    commit,
    path: directory,
  });
  if (entries.some((x) => x.type !== "blob" || !x.path.startsWith(`${directory}/`)))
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
      if (error.code === "SOURCE_ABSENT") {
        missing.push({
          vehicleId: id,
          sourcePath: path,
          reason: "flightmodel-not-found",
          code: "SOURCE_ABSENT",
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
      if (error.code === "SOURCE_ABSENT") {
        missing.push({
          sourcePath: path,
          reason: "referenced-source-absent",
          code: "SOURCE_ABSENT",
        });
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
    directoryProof,
    directoryEntries: entries.filter((x) => x.path.endsWith(".blkx")).map((x) => x.path),
  };
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = await collect({
    ...localOptionsFromArgs(),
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
