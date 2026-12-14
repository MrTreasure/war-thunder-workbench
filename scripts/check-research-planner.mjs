import assert from "node:assert/strict";
import { calculate } from "../src/planner.ts";
import { researchRankGroups } from "../src/research-ranks.ts";
import { refreshWorkspaceDocuments } from "../src/workspace-documents.ts";
import { visibleCountryTrees } from "../src/owned-only-vehicles.ts";
import hiddenCatalog from "../data/owned-only-vehicles.json" with { type: "json" };
import { researchPrice, parseRate, quoteCents } from "../src/quotes.ts";
import { catalogVersion } from "../src/catalog-version.ts";

const oldSource = { version: "2.62.0.9", commit: "a".repeat(40) };
const currentSource = { version: "2.62.0.25", commit: "b".repeat(40) };
const preview = (source) => ({
  unit: {
    provenance: {
      version: source.version,
      source: `https://github.com/gszabi99/War-Thunder-Datamine/blob/${source.commit}/version`,
    },
  },
});
assert.equal(catalogVersion(null), null);
assert.equal(catalogVersion({}), null, "Never label unknown data with the UI build version");
assert.deepEqual(
  catalogVersion({ datamine: oldSource }),
  oldSource,
  "Cached snapshots retain their release",
);
assert.equal(
  catalogVersion({ previewVehicles: [preview(oldSource), preview(currentSource)] }),
  null,
  "Legacy per-vehicle provenance cannot supply the catalog version",
);
assert.deepEqual(catalogVersion({ datamine: currentSource }), currentSource);
assert.deepEqual(
  catalogVersion({ datamine: oldSource, previewVehicles: [preview(currentSource)] }),
  oldSource,
  "Explicit snapshot metadata takes priority over individual previews",
);
assert.equal(
  catalogVersion({ previewVehicles: [preview({ version: "unknown", commit: "a".repeat(40) })] }),
  null,
);
assert.equal(catalogVersion({ datamine: { ...currentSource, version: "unknown" } }), null);
assert.equal(catalogVersion({ datamine: { ...currentSource, commit: "short" } }), null);

for (const category of ["ground", "ships", "boats", "aviation", "helicopters"]) {
  const price = category === "aviation" || category === "helicopters" ? "2" : "3";
  assert.equal(researchPrice(category), price);
  assert.equal(researchPrice(category, "  "), price);
  for (const saved of ["0", "1.25", "8"]) {
    assert.equal(researchPrice(category, saved), saved, "Preserve explicit local/cloud rates");
  }
  assert.equal(
    quoteCents([{ rp: 12500, rateCents: parseRate(researchPrice(category)) }]),
    price === "3" ? 375 : 250,
    "Default quotes use cents per 10,000 RP without float accumulation",
  );
}
assert.equal(researchPrice("unknown"), "");

const planKey = "wt-planner-v1:ground:ussr";
const browserA = [{ key: planKey, value: { target: "old-target" }, revision: 1 }];
const savedOnBrowserB = [{ key: planKey, value: { target: "new-target" }, revision: 2 }];
const originalBrowserA = JSON.stringify(browserA);
assert.deepEqual(
  refreshWorkspaceDocuments(savedOnBrowserB, browserA),
  savedOnBrowserB,
  "Returning to browser A must load the research target saved by browser B",
);
assert.deepEqual(
  refreshWorkspaceDocuments(browserA, savedOnBrowserB),
  savedOnBrowserB,
  "A stale GET cannot overwrite a newer completed save",
);
const deletedPlan = [{ key: planKey, value: null, revision: 3 }];
assert.deepEqual(refreshWorkspaceDocuments(deletedPlan, savedOnBrowserB), deletedPlan);
assert.deepEqual(refreshWorkspaceDocuments(savedOnBrowserB, deletedPlan), deletedPlan);
assert.equal(JSON.stringify(browserA), originalBrowserA, "Refresh must not mutate stored input");

const node = (id, rank, { kind = "research", req = null, rp = 100, nodeId = id } = {}) => ({
  id: nodeId,
  req,
  members: [
    { id, rank, kind, req, rp, name: id, side: kind === "research" ? "research" : "special" },
  ],
});
const tree = {
  ranks: [
    {
      rank: "I",
      research: [node("starter", "I"), node("extra1", "I"), node("extra2", "I", { rp: 200 })],
      special: [
        node("pack", "I", { kind: "pack", rp: 0 }),
        node("gold", "I", { kind: "gold", rp: 0, nodeId: "gold_alias" }),
        node("not_owned_pack", "I", { kind: "pack", rp: 0 }),
      ],
    },
    { rank: "II", research: [node("target", "II", { req: "starter", rp: 1000 })], special: [] },
    { rank: "III", research: [], special: [node("high_pack", "III", { kind: "pack", rp: 0 })] },
  ],
};
const options = { target: "target", gates: { I: 3, II: 1 } };
const hiddenVehicle = hiddenCatalog.vehicles.find(
  ({ unit }) => unit.id === "germ_panzerjager_panther_g2",
);
const hiddenPayload = {
  trees: { ground: { ...tree, columns: 1, specialColumns: 1, edges: [] } },
  ownedOnlyVehicles: [
    hiddenVehicle,
    { ...hiddenVehicle, unit: { ...hiddenVehicle.unit, id: "not_owned_pack" } },
  ],
};
const listedVehicles = (owned) =>
  visibleCountryTrees(hiddenPayload, owned).ground.ranks.flatMap((rank) =>
    rank.special.flatMap((row) => row.members.map((unit) => unit.id)),
  );
assert.deepEqual(listedVehicles(), ["pack", "gold", "high_pack"]);
assert.deepEqual(listedVehicles(new Set([hiddenVehicle.unit.id])), [
  "pack",
  "gold",
  "high_pack",
  hiddenVehicle.unit.id,
]);
assert.deepEqual(listedVehicles(new Set(["not_owned_pack"])), [
  "pack",
  "gold",
  "not_owned_pack",
  "high_pack",
]);
const withPremiums = calculate(tree, {
  ...options,
  owned: ["starter", "pack", "gold", "gold_alias", "pack", "foreign_country_vehicle"],
});
assert.deepEqual(withPremiums.errors, []);
assert.equal(withPremiums.total, 1000);
assert.deepEqual(
  withPremiums.rows.map((row) => row.unit.id),
  ["target"],
);
const gate = withPremiums.gates.find((gate) => gate.rank === "I");
assert.equal(
  gate.have,
  3,
  "Owned packs and gold vehicles count, aliases and repeated IDs count once",
);
assert.equal(gate.havePack, 1);
assert.equal(gate.haveGold, 1);
assert.equal(
  gate.added,
  0,
  "No extra research is needed when owned premium vehicles fill the gate",
);

const withoutPremiums = calculate(tree, { ...options, owned: ["starter"] });
assert.equal(withoutPremiums.total, 1300);
assert.equal(withoutPremiums.gates[0].have, 1);
assert.equal(withoutPremiums.gates[0].added, 2);
assert(
  withoutPremiums.rows.every((row) => row.unit.side === "research"),
  "Unowned premiums must never be chosen as RP filler",
);
const highPremium = calculate(tree, { ...options, owned: ["starter", "high_pack"] });
assert.equal(
  highPremium.unlocked,
  1,
  "Owning a high-rank pack does not unlock regular research ranks",
);
assert.equal(highPremium.total, 1300, "Only vehicles of the required rank contribute to its gate");

const entries = [
  { id: "b", rank: "II", rp: 400 },
  { id: "a", rank: "I", rp: 0 },
  { id: "c", rank: "II", rp: 600 },
  { id: "unknown", rank: "III", rp: null },
];
const snapshot = JSON.stringify(entries);
const groups = researchRankGroups(entries);
assert.deepEqual(
  groups.map(({ rank, rp }) => [rank, rp]),
  [
    ["I", 0],
    ["II", 1000],
    ["III", null],
  ],
);
assert.deepEqual(
  groups[1].entries.map(({ id }) => id),
  ["b", "c"],
  "Keep the saved research order within each rank",
);
assert.equal(JSON.stringify(entries), snapshot, "Grouping must not alter saved quotations");
const progressed = calculate(tree, {
  ...options,
  owned: ["starter", "pack", "gold"],
  progress: 150,
});
assert.equal(
  researchRankGroups(progressed.rows.map((row) => ({ rank: row.unit.rank, rp: row.rp })))[0].rp,
  850,
  "Rank subtotals use remaining RP, including target progress",
);
console.log(
  "Research ranks verified: remaining RP subtotals, unknown costs, stable snapshots, pack/GE ownership, alias deduplication and rank gates.",
);

const starterTree = structuredClone(tree);
starterTree.ranks[0].research[0].members[0].rp = 0;
const starterPlan = calculate(starterTree, { target: "target", gates: { I: 1 } });
assert.deepEqual(starterPlan.errors, []);
assert.deepEqual(
  starterPlan.rows.map((row) => row.unit.id),
  ["target"],
);
assert.equal(starterPlan.total, 1000);
assert.equal(calculate(starterTree, { target: "extra1" }).total, 100);
const { remainingResearchPoints } = await import("../src/vehicle-research-display.ts");
assert.equal(remainingResearchPoints(0, null), 0);
assert.equal(remainingResearchPoints(0, undefined), 0);
assert.equal(remainingResearchPoints(null, null), undefined);
