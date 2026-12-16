/** Refresh the existing preview registry from one explicit, verified local Git pin. */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readGitSource, fullSha } from "./datamine-git-source.mjs";
import { parseCsv, prerequisite } from "./reconcile-datamine-vehicles.mjs";
const { values } = parseArgs({
  options: {
    commit: { type: "string" },
    repository: { type: "string", default: "/vol1/1000/appdata/war-thunder-datamine/repository" },
  },
});
const commit = fullSha(values.commit),
  sources = {};
const read = async (path) => {
  const result = await readGitSource({ repositoryPath: values.repository, commit, path });
  sources[path] = { ...result.provenance, source: result.provenance.url };
  return path.endsWith(".blkx") ? JSON.parse(result.body) : result.body.toString();
};
const version = (await read("version")).trim();
assert.match(version, /^\d+\.\d+\.\d+\.\d+$/);
const costPath = "char.vromfs.bin_u/config/wpcost.blkx";
const costs = await read(costPath),
  shop = await read("char.vromfs.bin_u/config/shop.blkx");
const tags = await read("char.vromfs.bin_u/config/unittags.blkx");
const csv = parseCsv(await read("lang.vromfs.bin_u/lang/units.csv")),
  header = csv.shift();
const names = new Map(csv.map((row) => [row[0], row]));
const weaponCsv = parseCsv(await read("lang.vromfs.bin_u/lang/units_weaponry.csv"));
const weaponHeader = weaponCsv.shift();
const weaponNames = new Map(weaponCsv.map((row) => [row[0], row]));
const array = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);
const weaponName = (path) => {
  const id = path
    .split("/")
    .at(-1)
    .replace(/\.blk$/, "");
  const row = weaponNames.get(`weapons/${id}/short`) || weaponNames.get(`weapons/${id}`);
  return row?.[weaponHeader.indexOf("<Chinese>")] || row?.[weaponHeader.indexOf("<English>")] || id;
};
const positions = new Map();
for (const [country, sections] of Object.entries(shop))
  for (const [category, tree] of Object.entries(sections))
    tree.range.forEach((column, columnIndex) => {
      for (const [id, node] of Object.entries(column)) {
        const add = (unitId, leaf, group) =>
          positions.set(unitId, {
            country: country.replace(/^country_/, ""),
            category: category === "army" ? "ground" : category,
            column: columnIndex,
            group,
            reqAir: leaf.reqAir ?? null,
            flags: leaf,
          });
        if (Object.hasOwn(node, "rank")) add(id, node, null);
        else
          for (const [member, leaf] of Object.entries(node))
            if (leaf && typeof leaf === "object" && Object.hasOwn(leaf, "rank"))
              add(member, leaf, id);
      }
    });
const target = "data/datamine-vehicle-preview.json",
  preview = JSON.parse(await readFile(target, "utf8"));
const roman = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const brFields = {
  ab: "economicRankArcade",
  rb: "economicRankHistorical",
  sb: "economicRankSimulation",
  trb: "economicRankTankHistorical",
  tsb: "economicRankTankSimulation",
};
const checkedAt = new Date().toISOString(),
  changes = [],
  missing = [];
for (const entry of preview.vehicles) {
  const unit = entry.unit,
    cost = costs[unit.id],
    position = positions.get(unit.id);
  if (!cost) {
    if (!position) {
      // Both identity sources must agree before hiding an obsolete preview.
      entry.removedFromGame = true;
      entry.sourceAbsence = {
        commit,
        version,
        checkedAt,
        sources: [sources[costPath], sources["char.vromfs.bin_u/config/shop.blkx"]],
      };
      continue;
    }
    missing.push(unit.id);
    continue;
  }
  entry.removedFromGame = false;
  const before = JSON.stringify(unit.datamineConfig?.fields);
  const previousModel = unit.datamineConfig?.fields?.gameModel;
  const fields = Object.fromEntries(
    Object.keys(unit.datamineConfig?.fields || {}).map((key) => [
      key,
      { present: Object.hasOwn(cost, key), value: cost[key] ?? null },
    ]),
  );
  if (previousModel) fields.gameModel = previousModel;
  unit.datamineConfig = { schemaVersion: 1, commit, version, checkedAt, fields };
  if (before !== JSON.stringify(fields)) changes.push(unit.id);
  for (const [mode, key] of Object.entries(brFields))
    if (Number.isSafeInteger(cost[key])) unit.br[mode] = cost[key];
  if (Number.isSafeInteger(cost.reqExp)) unit.rp = cost.reqExp;
  if (roman[cost.rank]) unit.rank = roman[cost.rank];
  if (Number.isSafeInteger(cost.value)) entry.silverCost = cost.value;
  if (position) {
    assert.equal(entry.country, position.country, `Country conflict: ${unit.id}`);
    assert.equal(entry.category, position.category, `Category conflict: ${unit.id}`);
    entry.column = position.column;
    entry.shopGroup = position.group;
    const req = prerequisite(cost, [position]);
    assert.notEqual(req.status, "conflict", `Prerequisite conflict: ${unit.id}`);
    if (req.status === "exact" || req.status === "explicit-none") unit.req = req.id;
  }
  entry.releaseDate = tags[unit.id]?.releaseDate ?? entry.releaseDate;
  const translation = names.get(`${unit.id}_shop`);
  for (const [key, language] of Object.entries({
    name: "<Chinese>",
    nameZhCN: "<Chinese>",
    nameEn: "<English>",
    nameRu: "<Russian>",
    nameJa: "<Japanese>",
  }))
    if (translation?.[header.indexOf(language)]) unit[key] = translation[header.indexOf(language)];
  unit.provenance = {
    ...unit.provenance,
    source: sources[costPath].url,
    sourceLabel: "客户端解包预览，非实装确认",
    commit,
    version,
    checkedAt,
  };
  if (["aviation", "helicopters"].includes(entry.category)) {
    const modelPath = `aces.vromfs.bin_u/gamedata/flightmodels/${unit.id}.blkx`;
    let model;
    try {
      model = await read(modelPath);
    } catch (error) {
      if (error.code === "SOURCE_ABSENT") continue;
      throw error;
    }
    const slots = model.WeaponSlots || {},
      points = Array.isArray(slots.WeaponSlot)
        ? slots.WeaponSlot
        : slots.WeaponSlot
          ? [slots.WeaponSlot]
          : [];
    const rows = [];
    for (const [key, label] of Object.entries({
      maxloadMass: "最大总挂载",
      maxloadMassLeftConsoles: "左侧挂载上限",
      maxloadMassRightConsoles: "右侧挂载上限",
      maxDisbalance: "最大载荷不平衡",
    }))
      if (typeof slots[key] === "number")
        rows.push({ key, label, value: slots[key], unit: "kg", pointer: `/WeaponSlots/${key}` });
    unit.datamineAircraft = {
      commit,
      version,
      checkedAt,
      source: sources[modelPath],
      parameters: rows,
      hardpoints: points
        .filter((p) => Number.isSafeInteger(p.index))
        .map((p) => ({
          index: p.index,
          label: p.label ?? p.number ?? null,
          options: (Array.isArray(p.WeaponPreset)
            ? p.WeaponPreset
            : p.WeaponPreset
              ? [p.WeaponPreset]
              : []
          )
            .filter((o) => typeof o.name === "string")
            .map((o) => {
              const names = array(o.Weapon)
                .filter((w) => typeof w.blk === "string")
                .map((w) => weaponName(w.blk));
              return [...new Set(names)].join(" + ") || (o.name === "common" ? "内置武器" : o.name);
            }),
        })),
    };
  }
}
assert.equal(missing.length, 0, `Missing existing preview IDs: ${missing.join(", ")}`);
preview.commit = commit;
preview.version = version;
preview.checkedAt = checkedAt;
preview.sources = Object.fromEntries(
  Object.entries(sources).filter(([path]) => !path.startsWith("aces.")),
);
preview.datamineNormalization ??= {};
preview.datamineNormalization.latest = {
  commit,
  version,
  checkedAt,
  sourceEvidence: preview.sources,
};
await writeFile(target, JSON.stringify(preview, null, 2) + "\n");
const releasePath = "data/vehicle-releases.json",
  releases = JSON.parse(await readFile(releasePath, "utf8"));
releases.commit = commit;
releases.source = sources["char.vromfs.bin_u/config/unittags.blkx"].url;
releases.checkedAt = checkedAt;
for (const [id, tag] of Object.entries(tags))
  if (typeof tag.releaseDate === "string") releases.vehicles[id] = tag.releaseDate;
await writeFile(releasePath, JSON.stringify(releases, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      commit,
      version,
      vehicles: preview.vehicles.length,
      changedConfiguration: changes,
      aircraft: preview.vehicles.filter((p) => p.unit.datamineAircraft).length,
    },
    null,
    2,
  ),
);
