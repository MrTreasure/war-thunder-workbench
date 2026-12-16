import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { supportedLoadoutWeapons } from "../src/supported-loadout-weapons.ts";
import parts from "../data/release-modification-names.json" with { type: "json" };
import ui from "../data/workbench-ui-assets.json" with { type: "json" };

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = (value) => value.normalize("NFKC").replaceAll("\u200b", "").trim().toLowerCase();
export function inspectDossiers(payload, registry) {
  const result = {};
  const active = registry.vehicles.filter(
    (v) => v.country === payload.country && !v.removedFromGame,
  );
  const confirmed = new Map((registry.confirmations?.vehicles ?? []).map((v) => [v.id, v]));
  const shipped = new Map();
  for (const [category, tree] of Object.entries(payload.trees))
    for (const rank of tree?.ranks ?? [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) shipped.set(unit.id, { unit, category, preview: false });
  for (const row of payload.previewVehicles) {
    assert(!shipped.has(row.unit.id), "Repeated vehicle " + row.unit.id);
    shipped.set(row.unit.id, { ...row, preview: true });
  }
  for (const row of active) {
    const raw = row.unit,
      id = raw.id,
      record = shipped.get(id),
      release = confirmed.get(id);
    assert(record && record.category === row.category, id + ": missing from country");
    assert.equal(record.preview, !release, id + ": incorrect directory");
    const { unit } = record;
    assert.equal(unit.release?.status, release ? "released" : "preview", id);
    if (release)
      assert(
        release.country === row.country && release.category === row.category,
        id + ": conflicting release",
      );
    const facts = unit.wikiDetails;
    const properties = facts?.performance?.equipment?.properties ?? [];
    const values = raw.datamineParameters?.values ?? [];
    const cards = supportedLoadoutWeapons(facts?.loadouts);
    const mods = payload.modifications[id]?.items ?? [];
    const missing = [];
    if (!values.length) missing.push("parameters");
    else
      for (const value of values)
        assert(
          properties.some((p) => p.id === value.pointer && p.value?.trim()),
          id + ": missing configuration " + value.pointer,
        );
    const source = raw.datamineConfig?.fields?.modifications;
    const eligible = Object.entries(source?.present ? (source.value ?? {}) : {}).filter(
      ([, v]) =>
        Number.isSafeInteger(v?.tier) &&
        v.tier > 0 &&
        Number.isSafeInteger(v.reqExp) &&
        v.reqExp >= 0,
    );
    if (values.length)
      for (const [part, v] of eligible) {
        const actual = mods.find((m) => m.id === part);
        if (!actual && !Object.hasOwn(parts.names, part)) {
          missing.push("name:" + part);
          continue;
        }
        assert(
          actual && actual.name && actual.tier === v.tier && actual.rp === v.reqExp,
          id + ": missing or invalid module " + part,
        );
      }
    const aircraft = raw.datamineAircraft;
    if (["aviation", "helicopters"].includes(row.category) && !aircraft) missing.push("aircraft");
    const expected = new Set(
      (aircraft?.hardpoints ?? [])
        .flatMap((p) => p.options)
        .filter((t) => t && !t.includes("_") && !t.includes(" + ") && !/[{}]/.test(t))
        .map(key),
    );
    if (expected.size) {
      const entries = facts?.loadouts?.compatibility ?? [];
      assert(cards.length > 0, id + ": no visible cards");
      for (const name of expected)
        assert(
          entries.some(
            (e) =>
              e.optionId === name &&
              e.stations.some(
                (s) =>
                  facts.loadouts.hardpoints.some((h) => h.id === s.hardpointId) &&
                  (s.count === null || s.count > 0),
              ),
          ),
          id + ": missing card " + name,
        );
      assert(
        cards.every((c) => c.imageUrl?.startsWith("https://")),
        id + ": missing card image",
      );
    }
    const coverage = {
      status: unit.release.status,
      properties: properties.length,
      parts: mods.length,
      cards: cards.length,
      images: cards.filter((c) => c.imageUrl && c.imageUrl !== ui.icons.loadout.url).length,
      details: cards.filter((c) => c.parameters.length).length,
    };
    result[id] = {
      country: row.country,
      category: row.category,
      coverage,
      missing,
      hash: digest([coverage, properties, mods, cards]),
    };
  }
  return result;
}

export function compareDossiers(before, after, removed = new Set()) {
  const changes = [],
    unsupported = [];
  for (const [id, prior] of Object.entries(before))
    if (!after[id] && !removed.has(id)) throw Error("Missing vehicle dossier: " + id);
  for (const [vehicleId, next] of Object.entries(after)) {
    const prior = before[vehicleId];
    const ctx = {
      vehicleId,
      country: next.country,
      category: next.category,
      sourcePath: "datamine-vehicle-preview.json",
      field: "dossier",
    };
    if (prior?.hash !== next.hash) {
      for (const field of ["properties", "parts", "cards", "images", "details"])
        if (prior?.coverage[field] > 0 && !next.coverage[field])
          throw Error(vehicleId + ": dossier lost " + field);
      changes.push({
        ...ctx,
        before: prior ? { ...prior.coverage, hash: prior.hash } : null,
        after: { ...next.coverage, hash: next.hash },
        kind: prior ? "updated" : "added",
      });
    }
    const gaps = next.missing.filter((item) => !prior?.missing.includes(item));
    if (gaps.length)
      unsupported.push({
        ...ctx,
        before: null,
        after: gaps,
        kind: "review",
        reason: "缺少可核对的详情来源或本地化",
      });
  }
  return { changes, unsupported };
}

if (process.argv[1] === import.meta.filename) {
  const { readFile, writeFile } = await import("node:fs/promises");
  const read = async (file) => JSON.parse(await readFile(file));
  const previous = await read("artifacts/dossier-baseline.json");
  const candidate = await read("data/generated/dossier-coverage.json");
  const removed = new Set(await read("artifacts/dossier-removed.json"));
  await writeFile(
    "artifacts/dossier-diff.json",
    JSON.stringify(compareDossiers(previous, candidate, removed)),
  );
}
