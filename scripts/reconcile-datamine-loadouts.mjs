import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  COMMIT,
  GAME_VERSION,
  PARSER_VERSION,
  importCosts,
  readSource,
  normalizePath,
  pool,
  useSnapshot,
  sha256,
} from "./datamine-loadout-source.mjs";
const offline = true;
if (process.argv.includes("--allow-network"))
  throw new Error(
    "Network acquisition belongs to the snapshot synchronizer; this parser is offline only.",
  );
const snapshotArg = process.argv.indexOf("--snapshot");
if (snapshotArg !== -1) {
  if (!process.argv[snapshotArg + 1]) throw new Error("--snapshot requires a directory");
  const treeArg = process.argv.indexOf("--snapshot-tree-dir");
  if (treeArg !== -1 && !process.argv[treeArg + 1])
    throw new Error("--snapshot-tree-dir requires a directory");
  useSnapshot(process.argv[snapshotArg + 1], treeArg === -1 ? null : process.argv[treeArg + 1]);
}
const cacheArg = process.argv.indexOf("--source-cache");
if (cacheArg !== -1 && !process.argv[cacheArg + 1])
  throw new Error("--source-cache requires a directory");
const versionSource = await readSource("version", { offline });
assert.equal(
  versionSource.body.toString("utf8").trim(),
  GAME_VERSION,
  "Pinned commit game version mismatch",
);
const costs = await importCosts(cacheArg === -1 ? null : process.argv[cacheArg + 1], { offline });
const details = JSON.parse(await readFile("data/vehicle-details.json", "utf8")).vehicles;
const previews = JSON.parse(await readFile("data/datamine-vehicle-preview.json", "utf8")).vehicles;
const ids = new Set(
  Object.entries(costs.data)
    .filter(([, v]) => ["air", "helicopter"].includes(v.unitMoveType))
    .map(([id]) => id),
);
// Include existing aircraft missing from the current economy and all preview aircraft.
const tree = JSON.parse(await readFile("data/trees.json", "utf8"));
function scan(node, category = null) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) scan(item, category);
    return;
  }
  if (node.id && !Array.isArray(node.members) && ["aviation", "helicopters"].includes(category))
    ids.add(node.id);
  for (const [key, value] of Object.entries(node))
    scan(value, ["aviation", "helicopters"].includes(key) ? key : category);
}
scan(tree.trees);
for (const p of previews) if (["aviation", "helicopters"].includes(p.category)) ids.add(p.unit.id);
const sorted = [...ids].sort();
console.log(`Pinned ${COMMIT} / ${GAME_VERSION}; ${sorted.length} aircraft; offline=${offline}`);
const fms = await pool(sorted, async (id, i) => {
  const r = await readSource(normalizePath(`gamedata/flightmodels/${id}.blk`), { offline });
  if (i % 100 === 0) console.log(`flightmodels ${i}/${sorted.length}`);
  return r;
});
const presetPaths = new Set();
for (const r of fms)
  if (r?.data)
    for (const p of array(r.data.weapon_presets?.preset))
      if (p.blk) presetPaths.add(normalizePath(p.blk));
console.log(`flightmodels read; ${presetPaths.size} explicit weaponPreset files`);
const paths = [...presetPaths].sort();
const prs = await pool(paths, async (path, i) => {
  const r = await readSource(path, { offline });
  if (i % 500 === 0) console.log(`weaponPresets ${i}/${paths.length}`);
  return r;
});
const presetSources = new Map(paths.map((p, i) => [p, prs[i]]));
const { acquireWeapons } = await import("./datamine-loadout-assets.mjs");
const assetSources = await acquireWeapons(
  [...fms, ...prs].map((r) => r.data).filter(Boolean),
  offline,
);
const localizationSource = await readSource("lang.vromfs.bin_u/lang/units_weaponry.csv", {
  offline,
});
const { parseCsv } = await import("./reconcile-datamine-vehicles.mjs");
const localization = new Map(
  parseCsv(localizationSource.body.toString("utf8"))
    .slice(1)
    .map((row, index) => [
      row[0].toLowerCase(),
      {
        nameEn: row[1] || null,
        nameZhCN: row[10] || null,
        sourcePath: localizationSource.proof.path,
        sourceRow: index + 2,
      },
    ]),
);
const sources = {
  [versionSource.proof.path]: versionSource.proof,
  [costs.proof.path]: costs.proof,
  [localizationSource.proof.path]: localizationSource.proof,
};
for (const r of [...fms, ...prs, ...assetSources.values()])
  if (r?.proof) sources[r.proof.path] = r.proof;
const { parseVehicle, summarize } = await import("./datamine-loadout-parser.mjs");
const vehicles = {},
  unresolved = [];
for (let i = 0; i < sorted.length; i++) {
  const id = sorted[i],
    fm = fms[i];
  vehicles[id] = parseVehicle(
    id,
    costs.data[id],
    details[id]?.loadouts,
    fm,
    presetSources,
    costs.proof.path,
    assetSources,
    localization,
  );
  if (!fm.proof) vehicles[id].sourceSha256 = costs.proof.sha256;
  if (fm.error)
    unresolved.push({
      vehicleId: id,
      kind:
        fm.code === "SOURCE_ABSENT"
          ? "flightmodel-source-absent"
          : fm.status === 404
            ? "flightmodel-source-404"
            : fm.code === "ABSENT"
              ? "flightmodel-offline-missing"
              : "flightmodel-network-error",
      ...fm,
    });
  for (const issue of vehicles[id].issues) unresolved.push({ vehicleId: id, ...issue });
}
for (const [path, r] of assetSources)
  if (r.error)
    unresolved.push({
      vehicleId: null,
      kind:
        r.code === "SOURCE_ABSENT"
          ? "weapon-source-absent"
          : r.status === 404
            ? "weapon-source-404"
            : r.code === "ABSENT"
              ? "weapon-offline-missing"
              : "weapon-network-error",
      path,
      ...r,
    });
const output = {
  schemaVersion: 1,
  candidate: true,
  commit: COMMIT,
  gameVersion: GAME_VERSION,
  checkedAt: new Date().toISOString(),
  parserVersion: PARSER_VERSION,
  sourceKind: "datamine",
  sources,
  weaponDefinitions: Object.fromEntries(
    [...assetSources]
      .filter(([, r]) => r.proof)
      .map(([path, r]) => [path, { sourcePath: path, sourceSha256: r.proof.sha256, raw: r.data }]),
  ),
  vehicles,
  unresolved,
  summary: summarize(vehicles, unresolved, sources),
};
const outputPath = "data/generated/datamine-loadout-facts.json";
if (process.argv.includes("--check")) {
  const stored = JSON.parse(await readFile(outputPath, "utf8"));
  function comparable(input) {
    const result = structuredClone(input);
    delete result.checkedAt;
    for (const proof of Object.values(result.sources)) delete proof.readAt;
    return result;
  }
  assert.equal(
    sha256(JSON.stringify(comparable(output))),
    sha256(JSON.stringify(comparable(stored))),
    "Offline replay differs from candidate; regenerate explicitly",
  );
  console.log("Offline replay matches candidate facts (read timestamps excluded).");
} else {
  await mkdir("data/generated", { recursive: true });
  const temp = `${outputPath}.${process.pid}.next`;
  await writeFile(temp, JSON.stringify(output) + "\n");
  await rename(temp, outputPath);
}
console.log(JSON.stringify(output.summary, null, 2));
function array(value) {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}
