import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { checkFiringAngles } from "./check-vehicle-reference.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const text = (value) =>
  typeof value === "string" && !/^(?:\s*|[-–—]+|unknown|n\/?a|not provided)$/i.test(value.trim());
const normalize = (value) => value.trim().replace(/\s+/g, " ");
const nonnegative = (value) => Number.isFinite(value) && value >= 0;
const storedInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const keys = (record) => Object.keys(record ?? {});
const sortedUnion = (...lists) => [...new Set(lists.flat())].sort();
const tuple = (...values) => JSON.stringify(values);
const count = (counts, key) => (counts[key] = (counts[key] ?? 0) + 1);
const available = (record) => record?.status === "available";
const own = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

function indexTrees(snapshot) {
  if (!snapshot?.trees || !keys(snapshot.trees).length) throw Error("Expected a tree snapshot");
  const index = new Map();
  for (const [category, countries] of Object.entries(snapshot.trees)) {
    for (const [country, tree] of Object.entries(countries)) {
      for (const rank of tree?.ranks ?? []) {
        for (const side of ["research", "special"]) {
          for (const node of rank[side]) {
            for (const unit of node.members) {
              if (!text(unit.id) || index.has(unit.id))
                throw Error(`Invalid or duplicate vehicle ID: ${unit.id}`);
              index.set(unit.id, {
                category,
                country,
                rank: rank.rank,
                side,
                br: unit.br,
                ge: unit.price,
              });
            }
          }
        }
      }
    }
  }
  if (!index.size) throw Error("Tree snapshot has no vehicles");
  return index;
}

function valueCoverage() {
  const states = { positive: 0, zero: 0, missing: 0 };
  return {
    comparable: 0,
    changed: 0,
    canonical: { ...states },
    wiki: { ...states },
    oneSidedCoverage: [],
  };
}

function coveredInteger(coverage, id, before, after) {
  const state = (value) => (!storedInteger(value) ? "missing" : value === 0 ? "zero" : "positive");
  const beforeState = state(before);
  const afterState = state(after);
  count(coverage.canonical, beforeState);
  count(coverage.wiki, afterState);
  const beforeKnown = beforeState !== "missing";
  const afterKnown = afterState !== "missing";
  if (!beforeKnown || !afterKnown) {
    if (beforeKnown !== afterKnown)
      coverage.oneSidedCoverage.push({
        id,
        canonical: beforeKnown ? before : null,
        wiki: afterKnown ? after : null,
      });
    return false;
  }
  coverage.comparable++;
  if (before !== after) coverage.changed++;
  return before !== after;
}

function compareTrees(canonical, wiki) {
  const canonicalIds = [...canonical.keys()].sort();
  const wikiIds = [...wiki.keys()].sort();
  const sharedIds = wikiIds.filter((id) => canonical.has(id));
  const modes = sortedUnion(
    ...[...canonical.values(), ...wiki.values()].map((vehicle) => keys(vehicle.br)),
  );
  const br = Object.fromEntries(modes.map((mode) => [mode, valueCoverage()]));
  const ge = valueCoverage();
  const changes = [];
  let zeroInvolvingValueChanges = 0;
  for (const id of sharedIds) {
    const before = canonical.get(id);
    const after = wiki.get(id);
    const fields = [];
    for (const field of ["category", "country", "rank", "side"]) {
      if (text(before[field]) && text(after[field]) && before[field] !== after[field])
        fields.push({ field, canonical: before[field], wiki: after[field] });
    }
    for (const mode of modes) {
      const previous = own(before.br, mode);
      const current = own(after.br, mode);
      if (coveredInteger(br[mode], id, previous, current)) {
        fields.push({ field: "br", mode, canonical: previous, wiki: current });
        if (previous === 0 || current === 0) zeroInvolvingValueChanges++;
      }
    }
    if (coveredInteger(ge, id, before.ge, after.ge))
      fields.push({ field: "ge", canonical: before.ge, wiki: after.ge });
    if (fields.length) changes.push({ id, fields });
  }
  const knownValueChanges = Object.values(br).reduce((sum, mode) => sum + mode.changed, 0);
  return {
    counts: {
      canonical: canonical.size,
      wiki: wiki.size,
      shared: sharedIds.length,
      changedVehicles: changes.length,
    },
    wikiOnlyIds: wikiIds.filter((id) => !canonical.has(id)),
    canonicalOnlyIds: canonicalIds.filter((id) => !wiki.has(id)),
    changes,
    brSummary: {
      knownValueChanges,
      positiveValueChanges: knownValueChanges - zeroInvolvingValueChanges,
      zeroInvolvingValueChanges,
      oneSidedCoverage: Object.values(br).reduce(
        (sum, mode) => sum + mode.oneSidedCoverage.length,
        0,
      ),
    },
    br,
    ge,
  };
}

function uniqueIndex(rows, identify) {
  const index = new Map();
  for (const row of rows ?? []) {
    const key = identify(row);
    if (key !== undefined && key !== null && key !== "")
      index.set(key, index.has(key) ? null : row);
  }
  return index;
}

function* sharedRows(before, after, identify = (row) => row.id) {
  const left = uniqueIndex(before, identify);
  const right = uniqueIndex(after, identify);
  for (const key of [...left.keys()].sort()) {
    if (left.get(key) && right.get(key)) yield [left.get(key), right.get(key)];
  }
}

function group() {
  return { comparedValues: 0, changes: [], status: { canonical: {}, wiki: {}, differences: [] } };
}

function recordStatus(report, id, before, after) {
  count(report.status.canonical, before);
  count(report.status.wiki, after);
  if (before !== after) report.status.differences.push({ id, canonical: before, wiki: after });
}

function compareValues(report, id) {
  return (path, before, after) => {
    if (text(before) && text(after)) {
      before = normalize(before);
      after = normalize(after);
    } else if (!(Number.isFinite(before) && Number.isFinite(after))) return;
    report.comparedValues++;
    if (before !== after) report.changes.push({ id, path, canonical: before, wiki: after });
  };
}

const angleField = (value) =>
  /vertical[\s_-]*guidance|elevation|depression|firing[\s_-]*angles?|pitch/i.test(value ?? "");

function compareParameters(before, after, compare, path) {
  const identity = (row) =>
    /^(grid-|parameter-)/.test(row.id) ? tuple(row.id, row.label) : row.id;
  for (const [left, right] of sharedRows(before, after, identity)) {
    if (![left.id, left.label, right.label].some(angleField))
      compare([...path, left.id], left.value, right.value);
  }
}

function comparePerformance(before, after, compare) {
  const metricId = (row) => row.id.replace(/-\d+$/, "");
  const identify = (row) =>
    angleField(row.id) || angleField(row.label)
      ? undefined
      : tuple(metricId(row), row.weaponName, row.unit, row.altitudeM, row.crewDependent);
  for (const [left, right] of sharedRows(before.metrics, after.metrics, identify)) {
    for (const mode of keys(left.modes).sort()) {
      for (const endpoint of ["stock", "spaded", "expert", "ace"]) {
        compare(
          [
            "metrics",
            {
              id: metricId(left),
              weaponName: left.weaponName ?? null,
              unit: left.unit,
              altitudeM: left.altitudeM ?? null,
              crewDependent: left.crewDependent,
            },
            mode,
            endpoint,
          ],
          left.modes[mode]?.[endpoint],
          right.modes?.[mode]?.[endpoint],
        );
      }
    }
  }
}

function compareGroundCombat(before, after, compare) {
  if (before.armorStatus === "available" && after.armorStatus === "available") {
    for (const [left, right] of sharedRows(before.armor, after.armor)) {
      for (const field of ["front", "side", "rear"])
        compare(["armor", left.id, field], left[field], right[field]);
    }
  }
  if (before.weaponsStatus !== "available" || after.weaponsStatus !== "available") return;
  for (const [left, right] of sharedRows(before.weapons, after.weapons, (weapon) => weapon.name)) {
    const weaponPath = ["weapons", left.name];
    compare([...weaponPath, "ammunition"], left.ammunition, right.ammunition);
    for (const [oldShell, newShell] of sharedRows(left.shells, right.shells)) {
      const path = [...weaponPath, "shells", oldShell.id];
      for (const field of ["caliberMm", "velocityMps", "massKg", "tntKg", "beltFilling"])
        compare([...path, field], oldShell[field], newShell[field]);
      compareParameters(oldShell.parameters, newShell.parameters, compare, [...path, "parameters"]);
      for (const table of ["penetration", "penetrationAngles"]) {
        const pointKey = (point) => tuple(point.distanceM, point.angleDeg);
        for (const [previous, current] of sharedRows(oldShell[table], newShell[table], pointKey)) {
          compare(
            [...path, table, previous.distanceM, previous.angleDeg ?? null, "mm"],
            previous.mm,
            current.mm,
          );
        }
      }
    }
  }
}

function compareEquipment(before, after, compare) {
  for (const field of ["properties", "optics"])
    compareParameters(before[field], after[field], compare, [field]);
  for (const [left, right] of sharedRows(before.features, after.features)) {
    compareParameters(left.parameters, right.parameters, compare, [
      "features",
      left.id,
      "parameters",
    ]);
  }
}

const mountKey = (row) =>
  text(row.name) && storedInteger(row.count) ? tuple(normalize(row.name), row.count) : undefined;

function compareMountedItems(before, after, compare, path) {
  for (const [left, right] of sharedRows(before, after, mountKey)) {
    if (text(left.weaponId) && text(right.weaponId) && left.weaponId !== right.weaponId) continue;
    const item = [...path, mountKey(left)];
    compare([...item, "weightKg"], left.weightKg, right.weightKg);
    compareParameters(left.parameters, right.parameters, compare, [...item, "parameters"]);
  }
}

function compareLoadouts(before, after, compare) {
  for (const [left, right] of sharedRows(before.limits, after.limits, (row) =>
    tuple(row.id, row.unit),
  )) {
    compare(["limits", left.id, left.unit, "value"], left.value, right.value);
  }
  compareMountedItems(before.compatibility, after.compatibility, compare, ["compatibility"]);
  const composition = (preset) => {
    const items = preset.items?.map(mountKey);
    return items?.length && items.every(Boolean) ? tuple(...items.sort()) : undefined;
  };
  for (const [left, right] of sharedRows(before.presets, after.presets, composition)) {
    compareMountedItems(left.items, right.items, compare, ["presets", composition(left)]);
  }
}

const referenceComparators = {
  performance: comparePerformance,
  groundCombat: compareGroundCombat,
  equipment: compareEquipment,
  loadouts: compareLoadouts,
};
const referenceGroup = (record, name) =>
  name === "performance" || name === "loadouts" ? record?.[name] : record?.performance?.[name];
const referenceStatus = (record, value) =>
  value?.status ?? (record ? "missing_group" : "missing_vehicle");

function trackAngles(coverage, category, id, vehicle) {
  const performance = vehicle?.performance;
  const record = performance?.firingAngles;
  if (record) {
    checkFiringAngles(record, id);
    if (record.htmlSha256 !== performance.htmlSha256 || record.checkedAt !== performance.checkedAt)
      throw Error(`Staged firing angles do not match the verified vehicle snapshot: ${id}`);
  }
  const entry = (coverage[category] ??= {
    vehicles: 0,
    statuses: {},
    vehiclesWithKnownEndpoints: 0,
    mountsWithKnownEndpoints: 0,
    rangesWithKnownEndpoints: 0,
    rangesWithBothEndpoints: 0,
    failedMounts: 0,
    failedRanges: 0,
    samples: [],
  });
  entry.vehicles++;
  count(entry.statuses, referenceStatus(vehicle, record));
  let sample;
  for (const mount of record?.mounts ?? []) {
    if (mount.status === "parse_failed") entry.failedMounts++;
    let known = false;
    for (const range of mount.ranges ?? []) {
      if (range.status === "parse_failed") entry.failedRanges++;
      const depression = Number.isFinite(range.depressionDeg);
      const elevation = Number.isFinite(range.elevationDeg);
      if (range.status !== "available" || !(depression || elevation)) continue;
      known = true;
      entry.rangesWithKnownEndpoints++;
      if (depression && elevation) entry.rangesWithBothEndpoints++;
      sample ??= {
        id,
        weaponIndex: mount.weaponIndex,
        weaponName: mount.weaponName,
        sourceLabel: range.sourceLabel,
        rawText: range.rawText,
        depressionDeg: depression ? range.depressionDeg : null,
        elevationDeg: elevation ? range.elevationDeg : null,
        source: record.source,
      };
    }
    if (known) entry.mountsWithKnownEndpoints++;
  }
  if (sample) {
    entry.vehiclesWithKnownEndpoints++;
    if (entry.samples.length < 3) entry.samples.push(sample);
  }
}

function compareReference(canonical, wiki, canonicalTrees, wikiTrees) {
  const groups = Object.fromEntries(keys(referenceComparators).map((key) => [key, group()]));
  const firingAnglesByClass = {};
  for (const id of sortedUnion([...wikiTrees.keys()], keys(wiki))) {
    const before = own(canonical, id);
    const after = own(wiki, id);
    for (const [name, compareGroup] of Object.entries(referenceComparators)) {
      const left = referenceGroup(before, name);
      const right = referenceGroup(after, name);
      const report = groups[name];
      recordStatus(report, id, referenceStatus(before, left), referenceStatus(after, right));
      if (available(left) && available(right)) compareGroup(left, right, compareValues(report, id));
    }
    const category = (wikiTrees.get(id) ?? canonicalTrees.get(id))?.category ?? "unknown";
    trackAngles(firingAnglesByClass, category, id, after);
  }
  return { stagedVehicles: keys(wiki).length, groups, firingAnglesByClass };
}

function compareWikiDetails(canonical, wiki) {
  const sections = { purchase: group(), rewards: group() };
  const purchaseKnown = (record) =>
    ["GE", "SL"].includes(record?.currency) && storedInteger(record.amount);
  for (const id of sortedUnion(keys(wiki), keys(canonical))) {
    const before = own(canonical, id);
    const after = own(wiki, id);
    for (const [section, report] of Object.entries(sections)) {
      const left = before?.[section];
      const right = after?.[section];
      const state = (value) =>
        !value
          ? "missing"
          : section === "purchase" && !purchaseKnown(value)
            ? "unknown"
            : "provided";
      recordStatus(report, id, state(left), state(right));
      if (!(Date.parse(right?.checkedAt) > Date.parse(left?.checkedAt))) continue;
      if (section === "purchase") {
        if (!purchaseKnown(left) || !purchaseKnown(right)) continue;
        report.comparedValues++;
        if (left.currency !== right.currency || left.amount !== right.amount) {
          report.changes.push({
            id,
            path: ["quote"],
            canonical: { currency: left.currency, amount: left.amount },
            wiki: { currency: right.currency, amount: right.amount },
          });
        }
        continue;
      }
      const compare = compareValues(report, id);
      for (const kind of ["sl", "rp"]) {
        const oldReward = left[kind];
        const newReward = right[kind];
        if (nonnegative(oldReward?.factor) && nonnegative(newReward?.factor))
          compare([kind, "factor"], oldReward.factor, newReward.factor);
        for (const field of ["basePercent", "percent"]) {
          for (const mode of keys(oldReward?.[field]).sort()) {
            const previous = own(oldReward[field], mode);
            const current = own(newReward?.[field], mode);
            if (nonnegative(previous) && nonnegative(current))
              compare([kind, field, mode], previous, current);
          }
        }
      }
    }
  }
  return sections;
}

function compareModifications(canonical, wiki) {
  const report = group();
  for (const id of sortedUnion(keys(wiki), keys(canonical))) {
    const left = own(canonical, id);
    const right = own(wiki, id);
    recordStatus(
      report,
      id,
      left?.status ?? (left ? "provided" : "missing"),
      right?.status ?? (right ? "provided" : "missing"),
    );
    const compare = compareValues(report, id);
    if (storedInteger(left?.totalRp) && storedInteger(right?.totalRp))
      compare(["totalRp"], left.totalRp, right.totalRp);
    for (const [before, after] of sharedRows(left?.items, right?.items)) {
      if (storedInteger(before.rp) && storedInteger(after.rp))
        compare(["items", before.id, "rp"], before.rp, after.rp);
    }
  }
  return report;
}

function compareResearch(canonical, wiki) {
  const report = { ...valueCoverage(), changes: [] };
  for (const id of sortedUnion(keys(wiki), keys(canonical))) {
    const before = own(canonical, id)?.rp;
    const after = own(wiki, id)?.rp;
    if (coveredInteger(report, id, before, after))
      report.changes.push({ id, canonical: before, wiki: after });
  }
  return report;
}

function vehicleRecords(snapshot) {
  if (
    snapshot?.schemaVersion !== 1 ||
    !snapshot.vehicles ||
    Array.isArray(snapshot.vehicles) ||
    typeof snapshot.vehicles !== "object"
  )
    throw Error("Expected a version 1 vehicle-details or vehicle-reference snapshot");
  return snapshot.vehicles;
}

export function buildReport({
  canonicalTrees,
  wikiTrees,
  canonicalDetails,
  reference,
  wikiDetails,
  canonicalModifications,
  modifications,
  canonicalResearch,
  research,
}) {
  const canonical = indexTrees(canonicalTrees);
  const wiki = indexTrees(wikiTrees);
  const report = {
    schemaVersion: 1,
    treeCheckedAt: {
      canonical: canonicalTrees.checkedAt ?? null,
      wiki: wikiTrees.checkedAt ?? null,
    },
    comparison: {
      scope:
        "Review only. One-sided IDs and missing fields do not establish additions or removals.",
      br: "Raw named modes; a present zero is known BR 1.0. Missing values are unavailable, not zero.",
      reference:
        "Matched values only. Positional loadout layouts, unmatched rows, provenance, and firing angles are excluded from change totals.",
      wikiDetails:
        "Known values only where the staged section's source timestamp is strictly newer.",
    },
    tree: compareTrees(canonical, wiki),
  };
  if (reference)
    report.reference = compareReference(
      vehicleRecords(canonicalDetails),
      vehicleRecords(reference),
      canonical,
      wiki,
    );
  if (wikiDetails)
    report.wikiDetails = compareWikiDetails(
      vehicleRecords(canonicalDetails),
      vehicleRecords(wikiDetails),
    );
  if (modifications)
    report.modifications = compareModifications(canonicalModifications, modifications);
  if (research) report.research = compareResearch(canonicalResearch, research);
  return report;
}

function inside(directory, path) {
  const rest = relative(directory, path);
  return rest && rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

async function main() {
  const { values } = parseArgs({
    options: {
      trees: { type: "string" },
      reference: { type: "string" },
      output: { type: "string" },
      "wiki-details": { type: "string" },
      modifications: { type: "string" },
      research: { type: "string" },
    },
  });
  if (!values.trees || !values.output)
    throw Error(
      "Usage: --trees=<file> --output=<new file under artifacts> [--reference=<file>] [--wiki-details=<file>] [--modifications=<file>] [--research=<file>]",
    );
  const artifacts = resolve(root, "artifacts");
  const output = resolve(values.output);
  if (!inside(artifacts, output))
    throw Error("Output must be inside the project's ignored artifacts directory");
  const actualOutput = resolve(await realpath(dirname(output)), basename(output));
  if (!inside(resolve(await realpath(root), "artifacts"), actualOutput))
    throw Error("Output must be inside the project's ignored artifacts directory");
  const wikiDetailsPath = values["wiki-details"];
  const [
    canonicalTrees,
    wikiTrees,
    canonicalDetails,
    reference,
    wikiDetails,
    canonicalModifications,
    modifications,
    canonicalResearch,
    research,
  ] = await Promise.all([
    readJson(resolve(root, "data/trees.json")),
    readJson(values.trees),
    (values.reference || wikiDetailsPath) && readJson(resolve(root, "data/vehicle-details.json")),
    values.reference && readJson(values.reference),
    wikiDetailsPath && readJson(wikiDetailsPath),
    values.modifications && readJson(resolve(root, "data/modifications.json")),
    values.modifications && readJson(values.modifications),
    values.research && readJson(resolve(root, "data/research.json")),
    values.research && readJson(values.research),
  ]);
  const report = buildReport({
    canonicalTrees,
    wikiTrees,
    canonicalDetails,
    reference,
    wikiDetails,
    canonicalModifications,
    modifications,
    canonicalResearch,
    research,
  });
  await writeFile(actualOutput, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  console.log(`Wrote ${relative(root, output)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await main();
