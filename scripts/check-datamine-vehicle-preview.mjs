import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withDatamineVehicles } from "../src/datamine-vehicle-preview.ts";
import { vehicleRelease } from "../src/vehicle-release.ts";
const read = async (name) =>
  JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), "utf8"));
const preview = await read("datamine-vehicle-preview.json");
const releases = await read("vehicle-releases.json");
const catalog = await read("generated/catalog.json");
for (const country of Object.keys(catalog.countries)) {
  const payload = await read(`generated/countries/country-${country}.json`);
  assert.deepEqual(
    payload.previewVehicles,
    preview.vehicles.filter((entry) => entry.country === country),
    "a country transport contains exactly its own preview facts",
  );
}
assert.match(preview.commit, /^[a-f0-9]{40}$/);
assert.equal(preview.vehicles.length, new Set(preview.vehicles.map(({ unit }) => unit.id)).size);
assert.equal(preview.vehicles.length, 37);
for (const source of Object.values(preview.sources)) {
  assert(source.source.includes(preview.commit));
  assert.match(source.sha256, /^[a-f0-9]{64}$/);
  assert(source.bytes > 0);
}
for (const [category, countries] of Object.entries(catalog.trees)) {
  for (const [country, original] of Object.entries(countries)) {
    const additions = preview.vehicles.filter((row) => row.country === country);
    const before = JSON.stringify(original);
    const tree = withDatamineVehicles(original, additions, category);
    assert.equal(JSON.stringify(original), before, "must preserve verified snapshot");
    if (!tree) continue;
    const units = tree.ranks
      .flatMap((r) => [...r.research, ...r.special])
      .flatMap((n) => n.members);
    const ids = new Set(units.map((u) => u.id));
    assert.equal(ids.size, units.length);
    for (const row of additions.filter((r) => r.category === category))
      assert(ids.has(row.unit.id), row.unit.id);
    for (const rank of tree.ranks)
      for (const side of ["research", "special"]) {
        const cells = rank[side].map((n) => `${n.column}/${n.row}`);
        assert.equal(
          cells.length,
          new Set(cells).size,
          `${country}/${category}/${rank.rank} collisions`,
        );
        for (const node of rank[side]) assert(node.row < rank.rows);
      }
    assert.equal(tree.counts.total, ids.size);
    assert.deepEqual(
      withDatamineVehicles(tree, additions, category),
      tree,
      "repeated merging must be idempotent",
    );
  }
}
const j35 = preview.vehicles.find((r) => r.unit.id === "j_35");
assert.equal(j35.country, "china");
assert.equal(j35.unit.rank, "IX");
assert.equal(j35.unit.rp, 410000);
assert.equal(preview.vehicles.filter((r) => r.unit.id.startsWith("f_35")).length, 8);
assert.equal(vehicleRelease("j_35", Date.parse("2026-12-05T00:00:00Z")).isNew, true);
const expires = Date.parse(releases.vehicles.j_35.replace(" ", "T") + "Z") + 28 * 86400000;
assert.equal(vehicleRelease("j_35", expires - 1).isNew, true);
assert.equal(vehicleRelease("j_35", expires).isNew, false);
assert.equal(vehicleRelease("unknown", Date.now()).isNew, false);
console.log(
  "Datamine preview: 37 sourced vehicles, collision-free country trees, immutable snapshots and marker expiry verified.",
);
