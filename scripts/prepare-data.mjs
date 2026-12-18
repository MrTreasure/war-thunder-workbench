import { normalizeDisplayNames } from "./localization-display-names.mjs";
import { countrySnapshot, projectCountry } from "./catalog-optimization.mjs";
import { validateBaseline } from "./catalog-baseline.mjs";
import { releaseDossiers } from "./release-dossiers.mjs";
import { withDatamineVehicles } from "../src/datamine-vehicle-preview.ts";
import { indexTree } from "../src/planner.ts";
import { prepareAppearance } from "./prepare-appearance.mjs";
import { readFile, writeFile, mkdir, rm, link, copyFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { countryBody, encodeCsv } from "../src/country-csv.mjs";
import { validateTreeRows } from "./tree-row-layout.mjs";
import { applyTreePlacementOverrides } from "./tree-placement-overrides.mjs";
import { attachDatamineRewards, validateDatamineRewards } from "./prepare-datamine-rewards.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
await prepareAppearance(root);
const json = async (name) => JSON.parse(await readFile(resolve(root, "data", name), "utf8"));
const [trees, research, purchases, planning, flags, taxonomy] = await Promise.all(
  [
    "trees.json",
    "research.json",
    "purchases.json",
    "planning.json",
    "flags.json",
    "taxonomy.json",
  ].map(json),
);
const modificationPresentation = await json("modification-presentation.json");
applyTreePlacementOverrides(trees.trees, (await json("tree-placement-overrides.json")).moves);
for (const [category, countries] of Object.entries(trees.trees))
  for (const [country, tree] of Object.entries(countries))
    validateTreeRows(tree, `${country}/${category}`);
const modificationTiers = await json("modification-tiers.json");
let modifications = {};
try {
  modifications = await json("modifications.json");
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const localization = await json("localization.json");
normalizeDisplayNames(localization);
const marketPrices = await json("market-prices.json");
const acquisition = await json("vehicle-acquisition.json");
const settings = await json("catalog-settings.json");
const lineup = await json("lineup-rules.json");
const lineupCodebook = await json("lineup-codebook.json");
const storePrices = await json("store-prices.json");
const vehicleDetails = await json("vehicle-details.json");
const datamineRewards = await json("datamine-rewards.json");
validateDatamineRewards(datamineRewards);
const dataminePreview = await json("datamine-vehicle-preview.json");
const enrich = dataminePreview.dossierSchema === 1 ? releaseDossiers(vehicleDetails) : null;
const confirmedRelease = dataminePreview.confirmations;
const confirmedIds = new Map(confirmedRelease?.vehicles.map((v) => [v.id, v]));
const releaseDates = await json("vehicle-releases.json");
const parameterFacts = new Map(
  dataminePreview.vehicles
    .filter((entry) => !entry.removedFromGame && entry.unit.datamineParameters)
    .map((entry) => [entry.unit.id, entry.unit.datamineParameters]),
);
function applyGroundFireArcs(unit) {
  const row = vehicleDetails.vehicles[unit.id]?.groundFireArcs;
  if (row) unit.groundFireArcs = row;
}
const storeOffers = await json("store-vehicle-offers.json");
const goldenEagleOffers = confirmedRelease
  ? await json("vehicle-golden-eagle-offers.json")
  : { vehicles: {} };
const localized = (value, proof) => {
  value.nameEn = value.name;
  value.nameZhCN = proof?.nameZhCN || null;
  value.nameJa = proof?.nameEn === value.name ? proof.nameJa || null : null;
  value.nameRu = proof?.nameEn === value.name ? proof.nameRu || null : null;
  if (proof?.nameEn === value.name && proof.nameZhCN) {
    value.name = proof.nameZhCN;
    value.localizationKey = proof.entry;
  }
};
const modificationCountries = new Map();
for (const categories of Object.values(trees.trees))
  for (const [country, tree] of Object.entries(categories))
    for (const rank of tree?.ranks || [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) modificationCountries.set(unit.id, country);
for (const [unitId, row] of Object.entries(modifications)) {
  const layout = modificationPresentation.layouts[unitId];
  if (layout)
    row.presentation = {
      groups: layout.groups,
      source: layout.source,
      checkedAt: layout.checkedAt,
    };
  for (const item of row.items) {
    localized(item, localization.modifications[item.id + "\t" + item.name]);
    const image = modificationPresentation.images[item.id];
    if (image && image.universal !== false) item.imageUrl = image.url;
    const countryImage =
      modificationPresentation.countryImages?.[item.id]?.[modificationCountries.get(unitId)];
    if (countryImage) item.imageUrl = countryImage.url;
    const position = layout?.items.find((entry) => entry.id === item.id);
    if (position?.imageUrl) item.imageUrl = position.imageUrl;
    item.tier = position?.row || modificationTiers.units[unitId]?.[item.id];
    if (position)
      item.position = { group: position.group, row: position.row, column: position.column };
  }
}
function applyPurchaseFacts(unit) {
  const offer = storeOffers.vehicles[unit.id];
  const proof = goldenEagleOffers.vehicles[unit.id] || offer || purchases[unit.id];
  if (offer) {
    unit.premium = offer.premium;
    unit.acquisition = {
      kind: "pack",
      label:
        storePrices.products[offer.productId]?.availability === "preorder" ? "礼包预购" : "礼包",
      reason: offer.reason,
      source: offer.store,
      checkedAt: offer.checkedAt,
      sha256: offer.sha256,
    };
  }
  if (proof) {
    if (proof.gePrice && !proof.store && !proof.market) {
      unit.kind = "gold";
      unit.price = proof.gePrice.regularGe;
      unit.gePrice = proof.gePrice;
      delete unit.packPrice;
    }
    unit.store = proof.store || null;
    unit.market = proof.market || null;
    if (unit.kind !== "gold" && unit.kind !== "squadron") {
      unit.kind = unit.premium
        ? proof.store
          ? "pack"
          : proof.market
            ? "market"
            : "premium"
        : proof.market
          ? "market"
          : "special";
    }
  }
  const quote = marketPrices.quotes[unit.id];
  if (quote) {
    if (!unit.market && !unit.store && ["premium", "special"].includes(unit.kind)) {
      unit.market = quote.source;
      unit.kind = "market";
    }
    if (unit.market !== quote.source) throw Error("Market source mismatch: " + unit.id);
    unit.marketPrice = quote;
  }
  if (unit.kind === "pack" && unit.store) {
    const productId = new URL(unit.store).searchParams.get("id");
    const price = storePrices.products[productId];
    if (!price) throw Error(`Missing pack price check: ${unit.id}/${productId}`);
    unit.packPrice = price;
  }
}
for (const { unit } of dataminePreview.vehicles) {
  attachDatamineRewards(unit, datamineRewards);
  applyGroundFireArcs(unit);
  const media = settings.vehicleMediaOverrides?.[unit.id];
  if (media) {
    unit.imageUrl = media.imageUrl;
    unit.thumbnailUrl = media.thumbnailUrl;
  }
  applyPurchaseFacts(unit);
}
const catalog = { schemaVersion: 1, ...trees, flags, planning, ...taxonomy, lineup };
for (const [category, values] of Object.entries(catalog.trees))
  for (const [country, tree] of Object.entries(values)) {
    if (!tree) continue;
    for (const rank of tree.ranks.slice(0, -1))
      if (!Number.isInteger(planning.gates?.[category]?.[country]?.[rank.rank]))
        throw Error(`Missing gate ${category}/${country}/${rank.rank}`);
    for (const rank of tree.ranks)
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) {
          if (parameterFacts.has(unit.id)) unit.datamineParameters = parameterFacts.get(unit.id);
          attachDatamineRewards(unit, datamineRewards);
          if (category === "ground") applyGroundFireArcs(unit);
          localized(unit, localization.vehicles[unit.id]);
          if (acquisition.vehicles[unit.id]) unit.acquisition = acquisition.vehicles[unit.id];
          if (vehicleDetails.vehicles[unit.id]) {
            const details = { ...vehicleDetails.vehicles[unit.id] };
            delete details.groundFireArcs;
            if (Object.keys(details).length) unit.wikiDetails = details;
          }
          unit.imageUrl =
            settings.vehicleMediaOverrides?.[unit.id]?.imageUrl ||
            settings.vehicleImageTemplate.replace("{id}", encodeURIComponent(unit.id));
          unit.thumbnailUrl =
            settings.vehicleMediaOverrides?.[unit.id]?.thumbnailUrl ||
            settings.vehicleThumbnailTemplate.replace("{id}", encodeURIComponent(unit.id));
          const rp = research[unit.id];
          if (Number.isSafeInteger(rp?.rp) && rp.rp >= 0) {
            unit.rp = rp.rp;
            unit.rpCheckedAt = rp.checkedAt;
          }
          applyPurchaseFacts(unit);
        }
  }
for (const countries of Object.values(catalog.trees))
  for (const tree of Object.values(countries)) {
    if (!tree) continue;
    for (const rank of tree.ranks)
      for (const node of [...rank.research, ...rank.special]) {
        if (node.group && localization.groups[node.id])
          localized(node, localization.groups[node.id]);
        else {
          node.name = node.members[0].name;
          node.nameEn = node.members[0].nameEn;
          node.nameRu = node.members[0].nameRu;
          node.nameJa = node.members[0].nameJa;
        }
      }
  }
await rm(resolve(root, "public/data"), { recursive: true, force: true });
await rm(resolve(root, "src/generated/countries"), { recursive: true, force: true });
await mkdir(resolve(root, "src/generated/countries"), { recursive: true });
await mkdir(resolve(root, "data/generated/countries"), { recursive: true });
await mkdir(resolve(root, "src/generated"), { recursive: true });
await mkdir(resolve(root, "data/generated"), { recursive: true });
await rm(resolve(root, "src/generated/csv"), { recursive: true, force: true });
await rm(resolve(root, "src/generated/csv-resource-urls.ts"), { force: true });
await rm(resolve(root, "src/generated/vehicle-facts"), { recursive: true, force: true });
await rm(resolve(root, "src/generated/vehicle-fact-modules.ts"), { force: true });
// Homepage labels are lightweight UI metadata; no nation payload is needed to name a saved target.
const homeNames = {};
const homeFlags = await json("player-vehicle-flags.json");
const homeFlagPolicy = await json("report-flag-policy.json");
const homeCardFields = [
  "id",
  "name",
  "nameZhCN",
  "nameEn",
  "kind",
  "premium",
  "role",
  "br",
  "rank",
  "price",
  "rp",
  "side",
  "store",
  "market",
  "packPrice",
  "marketPrice",
  "gePrice",
  "imageUrl",
  "thumbnailUrl",
];

for (const [category, countries] of Object.entries(catalog.trees))
  for (const [country, tree] of Object.entries(countries)) {
    const ancestry = indexTree(tree);
    for (const rank of tree?.ranks || [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) {
          const name = unit.nameZhCN || unit.name;
          const canonicalId = ancestry.aliases.get(unit.id) || unit.id;
          const entry = {
            country,
            category,
            name,
            canonicalId,
            parentId: ancestry.parents.get(canonicalId) || null,
            research: unit.side === "research",
          };
          // Shared compact card facts for targets, prerequisites and purchase watches.
          // Performance, modifications and loadouts remain in lazy country payloads.
          {
            const flagId =
              homeFlagPolicy.countryOverrides[country] ||
              homeFlagPolicy.sourceFlagOverrides[homeFlags.vehicles[unit.id]?.flagId] ||
              homeFlags.vehicles[unit.id]?.flagId;
            const flag = homeFlags.flags[flagId];
            entry.card = Object.fromEntries(
              homeCardFields
                .filter((key) => unit[key] !== undefined)
                .map((key) => [key, unit[key]]),
            );
            entry.card.name = name;
            if (flag) entry.flag = { id: flagId, name: flag.name, url: flag.source };
          }
          homeNames[unit.id] = entry;
        }
  }
await writeFile(
  resolve(root, "data/home-vehicle-names.json"),
  JSON.stringify({
    schemaVersion: 1,
    source: "localization.json and trees.json",
    vehicles: homeNames,
  }) + "\n",
);
// The complete snapshot is for build-time checks only; it is never published.
await writeFile(resolve(root, "data/generated/catalog.json"), JSON.stringify(catalog) + "\n");
const { trees: allTrees, audit, datamineNormalization: _privateHistory, ...metadata } = catalog;
const bootstrap = {
  ...metadata,
  availability: Object.fromEntries(
    Object.entries(allTrees).map(([category, countries]) => [
      category,
      Object.fromEntries(
        Object.entries(countries).map(([country, tree]) => [country, Boolean(tree)]),
      ),
    ]),
  ),
};
const previous = validateBaseline(await json("catalog-baseline.json")).manifest;
const sourceVersion = { version: dataminePreview.version, commit: dataminePreview.commit };
const manifest = { schemaVersion: 4, layout: 2, datamine: sourceVersion, countries: {} };
const legacyHashes = {};
const countryModules = [];
async function emit(country, original) {
  if (!previous.layout)
    legacyHashes[country] = createHash("sha256")
      .update(encodeCsv(countryBody(original)))
      .digest("hex");
  const { body, csv } = countrySnapshot(
    projectCountry(original, datamineRewards.sources),
    previous.countries[country],
  );
  const transport = `export default ${JSON.stringify(csv)};\n`;
  const sha256 = createHash("sha256").update(csv).digest("hex");
  const transportSha256 = createHash("sha256").update(transport).digest("hex");
  const key = `country-${country}`,
    stem = key + "." + transportSha256.slice(0, 16),
    file = stem + ".js";
  await writeFile(
    resolve(root, "data/generated/countries", key + ".json"),
    JSON.stringify(body) + "\n",
  );
  const js = resolve(root, "data/generated/countries", key + ".js"),
    ts = resolve(root, "src/generated/countries", stem + ".ts");
  await writeFile(js + ".next", transport);
  await rename(js + ".next", js);
  try {
    await link(js, ts);
  } catch (error) {
    if (!["EXDEV", "ENOTSUP", "EPERM", "EOPNOTSUPP"].includes(error.code)) throw error;
    await copyFile(js, ts);
  }
  countryModules.push(`${JSON.stringify(key)}: () => import("./countries/${stem}.ts")`);
  return {
    key,
    format: "csv-js-v1",
    file,
    sha256,
    bytes: Buffer.byteLength(csv),
    transportSha256,
    transportBytes: Buffer.byteLength(transport),
    checkedAt: body.checkedAt,
    datamine: body.datamine,
    // Keep the index compatible with already shipped 64 KiB readers. Full
    // field-level provenance remains in the hash-verified country payload.
    sources: Object.fromEntries(
      Object.entries(body.sources).map(([category, source]) => [
        category,
        { url: source.url, sha256: source.sha256 },
      ]),
    ),
  };
}
for (const country of Object.keys(catalog.countries)) {
  const nationTrees = {};
  const units = {};
  for (const category of Object.keys(catalog.categories)) {
    const tree = allTrees[category][country];
    nationTrees[category] = tree;
    if (!tree) continue;
    for (const rank of tree.ranks)
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members)
          if (modifications[unit.id]) {
            const row = modifications[unit.id];
            units[unit.id] =
              category === "ground"
                ? {
                    ...row,
                    items: row.items.map((item) =>
                      item.imageUrl || !item.id.endsWith("_ammo_pack")
                        ? item
                        : { ...item, imageUrl: modificationPresentation.fallbacks.groundAmmo.url },
                    ),
                  }
                : row;
          }
  }
  const additions = dataminePreview.vehicles.filter(
    (entry) => entry.country === country && !entry.removedFromGame,
  );
  if (confirmedRelease || enrich) {
    for (const [category, tree] of Object.entries(nationTrees)) {
      const released = additions.filter(
        (entry) => entry.category === category && confirmedIds.has(entry.unit.id),
      );
      const merged = withDatamineVehicles(tree, released, category);
      nationTrees[category] = merged;
      const seen = new Set();
      for (const rank of merged?.ranks ?? []) {
        for (const node of [...rank.research, ...rank.special])
          for (const unit of node.members) {
            if (seen.has(unit.id)) throw Error("Duplicate vehicle: " + unit.id);
            seen.add(unit.id);
            if (confirmedIds.has(unit.id)) {
              const confirmation = confirmedIds.get(unit.id);
              unit.release = {
                status: "released",
                date:
                  releaseDates.vehicles[unit.id] ??
                  (confirmation.announcedAt ?? confirmedRelease.announcedAt) + " 00:00:00",
                recentDays: releaseDates.recentDays,
                announcement: confirmation.announcement ?? confirmedRelease.source.url,
                silverCost: unit.dataminePreview?.silverCost ?? null,
              };
              delete unit.dataminePreview;
              enrich?.(unit, units);
              unit.provenance = {
                ...unit.provenance,
                announcement: confirmation.announcement ?? confirmedRelease.source.url,
                sourceLabel: "客户端配置",
              };
            }
          }
      }
      for (const entry of released)
        if (!seen.has(entry.unit.id)) throw Error("Missing announced vehicle: " + entry.unit.id);
    }
    for (const entry of additions)
      if (!confirmedIds.has(entry.unit.id)) {
        entry.unit.release = {
          status: "preview",
          date: entry.releaseDate ?? null,
          recentDays: releaseDates.recentDays,
        };
        enrich?.(entry.unit, units);
      }
  }
  const payload = {
    schemaVersion: 2,
    country,
    checkedAt: catalog.checkedAt,
    sources: catalog.sources,
    datamine: {
      version: dataminePreview.version,
      commit: dataminePreview.commit,
    },
    trees: nationTrees,
    modifications: units,
    lineupCodes: lineupCodebook.countries[country],
    previewVehicles: additions.filter((entry) => !confirmedIds.has(entry.unit.id)),
  };
  manifest.countries[country] = await emit(country, payload);
}
await writeFile(
  resolve(root, "src/generated/manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
await writeFile(resolve(root, "src/generated/bootstrap.json"), JSON.stringify(bootstrap) + "\n");
await writeFile(
  resolve(root, "src/generated/country-modules.ts"),
  `// Generated: load only the selected country's transport module.\nexport const countryModules: Record<string, () => Promise<{ default: string }>> = {\n${countryModules.join(",\n")}\n};\n`,
);
console.log(
  `Prepared ${catalog.audit.length} national trees in one file per country (all categories and modifications); no full catalog is published.`,
);

await writeFile(
  resolve(root, "data/generated/legacy-country-hashes.json"),
  JSON.stringify(legacyHashes) + "\n",
);
