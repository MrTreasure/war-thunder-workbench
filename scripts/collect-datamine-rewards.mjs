import assert from "node:assert/strict";
import { readFile, writeFile, rename } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readGitSource, fullSha } from "./datamine-git-source.mjs";
import { rewardValues } from "../src/datamine-reward-values.mjs";

const { values } = parseArgs({
  options: {
    commit: { type: "string" },
    repository: { type: "string", default: "/vol1/1000/appdata/war-thunder-datamine/repository" },
  },
});
const commit = fullSha(values.commit);
const paths = [
  "version",
  "char.vromfs.bin_u/config/wpcost.blkx",
  "char.vromfs.bin_u/config/rank.blkx",
  "char.vromfs.bin_u/config/warpoints.blkx",
  "gui.vromfs.bin_u/scripts/unit/unit.nut",
  "gui.vromfs.bin_u/scripts/unit/unitinfotype.nut",
  "gui.vromfs.bin_u/globals/ranks_common_shared.nut",
  "gui.vromfs.bin_u/std/math.nut",
];
const files = [];
for (const path of paths)
  files.push(await readGitSource({ path, commit, repositoryPath: values.repository }));
const version = files[0].body.toString().trim();
assert.match(version, /^\d+\.\d+\.\d+\.\d+$/);
// Fail on changes to the client formulas rather than silently reusing old semantics.
for (const [index, snippets] of [
  [
    4,
    [
      "wpMul   = stdMath.round_by_value(mul * (1.0 - premPart), isSpecial ? 0.05 : 0.1)",
      "premMul = stdMath.round_by_value(1.0 / (1.0 - premPart), 0.1)",
      "this.premPackAir               = uWpCost?.premPackAir ?? false",
      '(uWpCost?[$"rewardMul{mode}"] ?? 1.0) *',
    ],
  ],
  [
    5,
    [
      "unit.expMul * talismanMul * 100.0 + 0.5",
      "wpMuls.wpMul * wpMuls.premMul * 100.0 + 0.5",
      "isUnitSpecial(unit) ? (get_ranks_blk()?.goldPlaneExpMul ?? 1.0) : 1.0",
    ],
  ],
  [
    6,
    [
      '("costGold" in unit && unit.costGold.tointeger() > 0)',
      '("premPackAir" in unit && unit.premPackAir)',
    ],
  ],
  [7, ["math.floor(value.tofloat() / roundValue + 0.5) * roundValue"]],
])
  for (const snippet of snippets)
    assert(
      files[index].body.toString().includes(snippet),
      `Review changed client formula: ${paths[index]}`,
    );
const [costs, rank, warpoints] = files.slice(1, 4).map((file) => JSON.parse(file.body));
const trees = JSON.parse(await readFile("data/trees.json", "utf8"));
const ids = new Set();
for (const countries of Object.values(trees.trees))
  for (const tree of Object.values(countries))
    for (const tier of tree?.ranks ?? [])
      for (const node of [...tier.research, ...tier.special])
        for (const unit of node.members) ids.add(unit.id);
for (const name of ["owned-only-vehicles.json", "datamine-vehicle-preview.json"]) {
  try {
    const registry = JSON.parse(await readFile(`data/${name}`, "utf8"));
    for (const { unit } of registry.vehicles) ids.add(unit.id);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
// Wiki/catalog IDs are lowercase; native IDs retain Roman-numeral capitalization.
// Require a unique full-ID match, never a family or fuzzy variant match.
const sourceIds = new Map();
for (const id of Object.keys(costs)) {
  const key = id.toLowerCase();
  assert(!sourceIds.has(key), `Ambiguous native vehicle identity: ${key}`);
  sourceIds.set(key, id);
}
const vehicles = Object.fromEntries(
  [...ids].sort().map((id) => {
    const sourceId = sourceIds.get(id.toLowerCase()) ?? null;
    return [id, { sourceId, ...rewardValues(sourceId ? costs[sourceId] : null, rank, warpoints) }];
  }),
);
const result = {
  schemaVersion: 1,
  parserVersion: "datamine-rewards-v1",
  version,
  commit,
  checkedAt: files[1].provenance.checkedAt,
  sources: files.map((file) => file.provenance),
  vehicles,
};
const target = "data/datamine-rewards.json";
await writeFile(`${target}.next`, JSON.stringify(result) + "\n");
await rename(`${target}.next`, target);
console.log(
  JSON.stringify({
    version,
    commit,
    vehicles: ids.size,
    available: Object.values(vehicles).filter((row) => row.status === "available").length,
    missing: Object.entries(vehicles)
      .filter(([, row]) => row.status === "not_present")
      .map(([id]) => id),
  }),
);
