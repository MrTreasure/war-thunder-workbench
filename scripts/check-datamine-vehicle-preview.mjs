import { fieldEvidence, projectUnit } from "./catalog-optimization.mjs";
import { inspectDossiers, compareDossiers } from "./dossier-coverage.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withDatamineVehicles } from "../src/datamine-vehicle-preview.ts";
import { vehicleRelease } from "../src/vehicle-release.ts";
import { goldenEagleQuote } from "../src/vehicle-golden-eagles.ts";
const read = async (name) =>
  JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), "utf8"));
const preview = await read("datamine-vehicle-preview.json");

const confirmations = preview.confirmations;
const catalog = await read("generated/catalog.json");
const storeOffers = await read("store-vehicle-offers.json");
const storePrices = await read("store-prices.json");
const marketPrices = await read("market-prices.json");
const vehicleDetails = await read("vehicle-details.json");
const rewards = await read("datamine-rewards.json");
const manifest = JSON.parse(await readFile("src/generated/manifest.json", "utf8"));
assert.deepEqual(manifest.datamine, { version: preview.version, commit: preview.commit });
const shipped = new Map();
for (const country of Object.keys(catalog.countries)) {
  const payload = await read(`generated/countries/country-${country}.json`);
  for (const tree of Object.values(payload.trees))
    for (const rank of tree?.ranks ?? [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) shipped.set(unit.id, unit);
  const expected = preview.vehicles.filter(
    (entry) =>
      entry.country === country &&
      !entry.removedFromGame &&
      !confirmations.vehicles.some((v) => v.id === entry.unit.id),
  );
  assert.deepEqual(
    payload.previewVehicles.map((row) => row.unit.id),
    expected.map((row) => row.unit.id),
  );
  for (const entry of expected) {
    const actual = payload.previewVehicles.find((row) => row.unit.id === entry.unit.id);
    const offer = storeOffers.vehicles[entry.unit.id];
    const enriched = structuredClone(entry);
    const quote = marketPrices.quotes[entry.unit.id];
    if (quote) {
      assert(!offer, "A preview coupon cannot replace an active store offer");
      Object.assign(enriched.unit, { kind: "market", market: quote.source, marketPrice: quote });
    }
    const arcs = vehicleDetails.vehicles[entry.unit.id]?.groundFireArcs;
    if (arcs) enriched.unit.groundFireArcs = arcs;
    assert.deepEqual(actual.unit.groundFireArcs, enriched.unit.groundFireArcs);
    const { datamineRewards, release, wikiDetails, ...baseUnit } = actual.unit;
    if (entry.unit.wikiDetails) baseUnit.wikiDetails = wikiDetails;
    assert.equal(release.status, "preview");
    assert.equal(vehicleRelease(actual.unit).preview, true);
    shipped.set(actual.unit.id, actual.unit);
    const reward = rewards.vehicles[entry.unit.id] ?? {
      sourceId: null,
      rp: null,
      sl: null,
      status: "not_collected",
    };
    assert.equal(datamineRewards.status, reward.status);
    assert.equal(datamineRewards.commit, rewards.commit);
    assert.equal(datamineRewards.sourceId, reward.sourceId);
    assert.deepEqual(datamineRewards.rp, reward.rp);
    assert.deepEqual(datamineRewards.sl, reward.sl);
    assert.deepEqual(payload.rewardSources, rewards.sources);
    projectUnit(enriched.unit, !!payload.modifications[entry.unit.id]?.items.length);
    if (!offer) {
      assert.deepEqual({ ...actual, unit: baseUnit }, enriched);
      continue;
    }
    assert.deepEqual(
      { ...actual, unit: entry.unit },
      entry,
      "Store facts cannot move a preview vehicle",
    );
    assert.equal(actual.unit.kind, "pack");
    assert.equal(actual.unit.premium, offer.premium);
    assert.equal(actual.unit.store, offer.store);
    assert.equal(new URL(offer.store).searchParams.get("id"), offer.productId);
    assert.deepEqual(actual.unit.packPrice, storePrices.products[offer.productId]);
    assert.equal(actual.unit.acquisition.source, offer.store);
    assert.equal(actual.unit.imageUrl, entry.unit.imageUrl);
    assert.equal(actual.unit.thumbnailUrl, entry.unit.thumbnailUrl);
    assert.deepEqual(actual.unit.provenance, entry.unit.provenance);
  }
  assert.deepEqual(payload.datamine, manifest.countries[country].datamine);
}
assert.match(preview.commit, /^[a-f0-9]{40}$/);
assert.equal(preview.vehicles.length, new Set(preview.vehicles.map(({ unit }) => unit.id)).size);
assert(preview.vehicles.length > 0, "verified preview registry must not be empty");
for (const { country, category, unit } of preview.vehicles) {
  assert(Object.hasOwn(catalog.countries, country));
  assert(Object.hasOwn(catalog.categories, category));
  let proof = unit.provenance;
  if (!proof) {
    const normalization = [
      preview.datamineNormalization.latest,
      ...Object.entries(preview.datamineNormalization.fields)
        .filter(([key]) => key.startsWith(unit.id + "/"))
        .map(([, value]) => value),
    ].find((row) => row.commit === unit.datamineConfig.commit);
    assert(normalization, unit.id);
    assert.equal(unit.datamineConfig.commit, normalization.commit);
    assert.equal(unit.datamineConfig.version, normalization.version);
    const source = fieldEvidence(preview.datamineNormalization, normalization)[
      "char.vromfs.bin_u/config/wpcost.blkx"
    ];
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert(source.bytes > 0);
    proof = { source: source.source, version: unit.datamineConfig.version };
  }
  assert.match(
    proof.source,
    /^https:\/\/(?:github\.com\/gszabi99\/War-Thunder-Datamine\/blob|raw\.githubusercontent\.com\/gszabi99\/War-Thunder-Datamine)\/[a-f0-9]{40}\//,
  );
  assert.match(proof.version, /^\d+\.\d+\.\d+\.\d+$/);
}
for (const source of Object.values(preview.sources)) {
  assert.match(
    source.source,
    /^https:\/\/(?:github\.com\/gszabi99\/War-Thunder-Datamine\/blob|raw\.githubusercontent\.com\/gszabi99\/War-Thunder-Datamine)\/[a-f0-9]{40}\//,
  );
  assert.match(source.sha256, /^[a-f0-9]{64}$/);
  assert(source.bytes > 0);
}
const latest = preview.datamineNormalization?.latest;
if (latest) {
  assert.equal(latest.commit, preview.commit);
  assert.equal(latest.version, preview.version);
  assert(latest.sourceEvidence?.version, "normalized catalogs retain the exact version proof");
  for (const source of Object.values(latest.sourceEvidence)) {
    assert(source.source.includes(preview.commit));
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert(source.bytes > 0);
  }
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
    for (const row of additions.filter((r) => r.category === category && !r.removedFromGame))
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
// The same ID can graduate without a new application build.
const candidate = {
  id: "future-release",
  release: { status: "preview", date: "2026-12-16 00:00:00", recentDays: 7 },
};
const day = Date.parse("2026-12-16T00:00:00Z");
assert.equal(vehicleRelease(candidate, day).preview, true);
candidate.release.status = "released";
assert.equal(vehicleRelease(candidate, day).preview, false);
assert.equal(vehicleRelease(candidate, day).isNew, true);
assert.equal(vehicleRelease(candidate, day + 7 * 86400000).isNew, false);
for (const confirmed of confirmations.vehicles) {
  const entry = preview.vehicles.find((row) => row.unit.id === confirmed.id);
  if (entry?.removedFromGame) continue;
  const unit = shipped.get(confirmed.id);
  assert.equal(unit.release.status, "released", confirmed.id);
  const start = Date.parse(unit.release.date.replace(" ", "T") + "Z");
  const expires = start + unit.release.recentDays * 86400000;
  assert(Number.isFinite(start) && expires > start);
  assert.equal(vehicleRelease(unit, start - 1).isNew, false);
  assert.equal(vehicleRelease(unit, start).isNew, true);
  assert.equal(vehicleRelease(unit, expires).isNew, false);
  const parameters = entry.unit.datamineParameters;
  assert(parameters?.values.length, confirmed.id);
  assert.match(parameters.commit, /^[a-f0-9]{40}$/);
  for (const parameter of parameters.values) {
    const source = parameters.sources[parameter.sourceIndex];
    assert(source.url.includes(parameters.commit));
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert(source.bytes > 0);
    assert(!parameter.pointer.includes("Passport"));
  }
}
assert.equal(vehicleRelease({ id: "unknown" }, Date.now()).isNew, false);
const china = await read("generated/countries/country-china.json");
const prototype = china.trees.aviation.ranks
  .flatMap((rank) => [...rank.research, ...rank.special])
  .flatMap((node) => node.members)
  .find((unit) => unit.id === "jh_7a_prototype");
assert.equal(prototype.kind, "gold");
assert.equal(prototype.store, null);
assert.equal(prototype.packPrice, undefined);
assert.equal(goldenEagleQuote(prototype, Date.parse("2026-12-16T12:00:00Z")).amount, 6860);
assert.equal(goldenEagleQuote(prototype, Date.parse("2026-12-17T11:00:00Z") - 1).amount, 6860);
assert.equal(goldenEagleQuote(prototype, Date.parse("2026-12-17T11:00:00Z")).amount, 9800);
assert.equal(goldenEagleQuote(prototype, Date.parse("2026-12-14T11:00:00Z") - 1).amount, 9800);
console.log(
  `Datamine preview: ${preview.vehicles.length} sourced vehicles, global version metadata, collision-free country trees, immutable snapshots and marker expiry verified.`,
);

// A candidate can have valid hashes but still be unusable by the shipped reader.
const coverage = inspectDossiers(china, preview);
const example = china.trees.aviation.ranks
  .flatMap((r) => r.research.flatMap((n) => n.members))
  .find((u) => u.id === "j_35");
const cards = example.wikiDetails.loadouts;
delete example.wikiDetails.loadouts;
assert.throws(() => inspectDossiers(china, preview), /no visible cards/);
example.wikiDetails.loadouts = cards;
const modules = china.modifications[example.id];
delete china.modifications[example.id];
assert.throws(() => inspectDossiers(china, preview), /missing or invalid module/);
china.modifications[example.id] = modules;
const before = inspectDossiers(china, preview);
assert.deepEqual(compareDossiers(coverage, before).changes, []);
cards.compatibility[0].imageUrl = "https://example.invalid/test.png";
assert.equal(compareDossiers(before, inspectDossiers(china, preview)).changes.length, 1);
const lost = structuredClone(before);
lost.j_35.coverage.details = 0;
lost.j_35.hash = "changed";
assert.throws(() => compareDossiers(before, lost), /lost details/);
