import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const COMMIT = "5359b9a676cdc6ac6b055a26423a4291d198210b";
export const GAME_VERSION = "2.62.0.27";
export const PARSER_VERSION = "datamine-vehicle-facts-v1";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUTPUT = resolve(ROOT, "data/generated/datamine-vehicle-facts.json");
const CACHE = resolve(ROOT, "artifacts/private-datamine-cache", COMMIT);
const REPO = "gszabi99/War-Thunder-Datamine";
const PATHS = {
  version: "version",
  costs: "char.vromfs.bin_u/config/wpcost.blkx",
  shop: "char.vromfs.bin_u/config/shop.blkx",
  tags: "char.vromfs.bin_u/config/unittags.blkx",
  ranks: "char.vromfs.bin_u/config/rank.blkx",
  units: "lang.vromfs.bin_u/lang/units.csv",
};
const hash = (body) => createHash("sha256").update(body).digest("hex");
const json = (body) => JSON.parse(body.toString("utf8"));
const own = (o, k) => o != null && Object.hasOwn(o, k);
const integer = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const roman = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const stable = (v) => JSON.stringify(v);
const unique = (a) => [...new Set(a)];

// This candidate generator is intentionally offline. It never writes to the service cache.
async function source(key, readAt, sourceCache) {
  const path = PATHS[key],
    url = `https://raw.githubusercontent.com/${REPO}/${COMMIT}/${path}`;
  let body, proof;
  try {
    body = await readFile(resolve(CACHE, path));
    const metadata = json(await readFile(resolve(CACHE, `${path}.source.json`)));
    for (const [k, v] of Object.entries({
      repository: REPO,
      commit: COMMIT,
      path,
      url,
      sha256: hash(body),
      bytes: body.length,
    }))
      assert.equal(metadata[k], v, `Invalid shared cache ${k}: ${path}`);
    assert(Number.isFinite(Date.parse(metadata.checkedAt)), `Invalid checkedAt: ${path}`);
    proof = {
      repository: REPO,
      commit: COMMIT,
      path,
      url,
      checkedAt: metadata.checkedAt,
      bytes: body.length,
      sha256: hash(body),
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (!sourceCache) {
      const failure = new Error(
        `Missing verified local source: ${path}; provide --source-cache <directory>. No HTTP request was made; source existence on GitHub is unknown.`,
      );
      failure.diagnostics = {
        missingLocalSources: [path],
        networkRequests: 0,
        networkGaps: [],
        http404: [],
      };
      throw failure;
    }
    const wrapper = json(await readFile(resolve(sourceCache, `${key}.json`)));
    assert.equal(typeof wrapper.text, "string", `Missing source text: ${path}`);
    body = Buffer.from(wrapper.text, "utf8");
    assert.equal(hash(body), wrapper.sha256, `Source wrapper SHA-256 mismatch: ${path}`);
    assert(Number.isFinite(Date.parse(wrapper.checkedAt)), `Invalid checkedAt: ${path}`);
    proof = {
      repository: REPO,
      commit: COMMIT,
      path,
      url,
      checkedAt: wrapper.checkedAt,
      bytes: body.length,
      sha256: wrapper.sha256,
    };
  }
  const target = resolve(CACHE, path);
  // A shared verified source is immutable; do not overwrite another agent's evidence.
  try {
    assert.equal(hash(await readFile(target)), proof.sha256, `Shared cache conflict: ${path}`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    try {
      await writeFile(target, body, { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      assert.equal(hash(await readFile(target)), proof.sha256);
    }
  }
  try {
    const existing = json(await readFile(`${target}.source.json`));
    for (const k of ["repository", "commit", "path", "url", "sha256", "bytes"])
      assert.equal(existing[k], proof[k]);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    try {
      await writeFile(`${target}.source.json`, `${JSON.stringify(proof, null, 2)}\n`, {
        flag: "wx",
        mode: 0o600,
      });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  return { body, proof: { ...proof, readAt, parserVersion: PARSER_VERSION } };
}

// Handles CSV quoted separators, escaped quotes, CRLF and multiline translations.
export function parseCsv(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        assert(quoted || field === "", "Unexpected CSV quote");
        quoted = !quoted;
      }
    } else if (!quoted && (c === ";" || c === "\n" || c === "\r")) {
      row.push(field);
      field = "";
      if (c !== ";") {
        rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else field += c;
  }
  assert(!quoted, "Unterminated CSV quote");
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function prerequisite(cost, positions) {
  const wp = own(cost, "reqAir") ? cost.reqAir : null;
  const shop = unique(positions.filter((p) => p.reqAir !== null).map((p) => p.reqAir));
  const values = unique([...(wp !== null ? [wp] : []), ...shop]);
  const valid = values.every((v) => typeof v === "string");
  return {
    id: valid && values.length === 1 && values[0] !== "" ? values[0] : null,
    status:
      !valid || values.length > 1
        ? "conflict"
        : !values.length
          ? "unknown"
          : values[0] === ""
            ? "explicit-none"
            : "exact",
    wpcostReqAir: wp,
    shopReqAir: shop.length === 1 ? shop[0] : shop.length ? shop : null,
  };
}

function shopIndex(shop) {
  const index = new Map();
  for (const [countryKey, sections] of Object.entries(shop)) {
    for (const [section, tree] of Object.entries(sections)) {
      assert(Array.isArray(tree.range), `Unknown shop structure: ${countryKey}/${section}`);
      tree.range.forEach((column, columnIndex) => {
        assert(column && typeof column === "object" && !Array.isArray(column));
        Object.entries(column).forEach(([id, node], order) => {
          const add = (unitId, leaf, group, memberOrder) => {
            const position = {
              country: countryKey.replace(/^country_/, ""),
              category: section === "army" ? "ground" : section,
              column: columnIndex,
              order,
              group,
              memberOrder,
              rank: integer(leaf.rank),
              reqAir: leaf.reqAir ?? null,
              flags: Object.fromEntries(
                Object.entries(leaf).filter(([k]) => k !== "rank" && k !== "reqAir"),
              ),
            };
            const list = index.get(unitId) || [];
            list.push(position);
            index.set(unitId, list);
          };
          if (own(node, "rank")) add(id, node, null, null);
          else {
            const members = Object.entries(node).filter(
              ([, v]) => v && typeof v === "object" && own(v, "rank"),
            );
            assert(members.length, `Unknown shop group: ${id}`);
            members.forEach(([member, leaf], n) => add(member, leaf, id, n));
          }
        });
      });
    }
  }
  return index;
}

async function generate(sourceCache) {
  const readAt = new Date().toISOString(),
    sources = {},
    inputs = {};
  for (const key of Object.keys(PATHS)) {
    const s = await source(key, readAt, sourceCache);
    sources[PATHS[key]] = s.proof;
    inputs[key] = s.body;
  }
  assert.equal(
    inputs.version.toString("utf8").trim(),
    GAME_VERSION,
    "Pinned game version mismatch",
  );
  const costs = json(inputs.costs),
    shop = json(inputs.shop),
    tags = json(inputs.tags),
    ranks = json(inputs.ranks);
  const baseline = {},
    inputProofs = {};
  for (const name of ["trees", "research", "datamine-vehicle-preview"]) {
    const body = await readFile(resolve(ROOT, `data/${name}.json`));
    baseline[name] = json(body);
    inputProofs[`data/${name}.json`] = { bytes: body.length, sha256: hash(body) };
  }
  const locals = new Map(),
    addLocal = (id, entry) => {
      assert.equal(typeof id, "string");
      const rows = locals.get(id) || [];
      rows.push(entry);
      locals.set(id, rows);
    };
  for (const [category, countries] of Object.entries(baseline.trees.trees))
    for (const [country, tree] of Object.entries(countries))
      for (const rank of tree?.ranks || [])
        for (const side of ["research", "special"])
          for (const node of rank[side])
            for (const unit of node.members)
              addLocal(unit.id, {
                source: "trees",
                country,
                category,
                rank: roman.indexOf(rank.rank),
                column: node.column,
                side,
                group: node.group ? node.id : null,
                unit,
              });
  for (const [id, unit] of Object.entries(baseline.research))
    addLocal(id, { source: "research", unit });
  for (const row of baseline["datamine-vehicle-preview"].vehicles)
    addLocal(row.unit.id, {
      source: "preview",
      silverCost: row.silverCost,
      country: row.country,
      category: row.category,
      rank: roman.indexOf(row.unit.rank),
      column: row.column,
      group: row.shopGroup ?? null,
      unit: row.unit,
    });
  const positions = shopIndex(shop);
  const ids = unique([
    ...locals.keys(),
    ...positions.keys(),
    ...Object.keys(costs).filter(
      (id) =>
        costs[id] &&
        typeof costs[id] === "object" &&
        costs[id].country &&
        costs[id].rank &&
        costs[id].unitClass,
    ),
  ]).sort();
  const csv = parseCsv(inputs.units.toString("utf8")),
    header = csv.shift(),
    translations = new Map();
  for (const row of csv) {
    if (!row[0]) continue;
    assert(!translations.has(row[0]), `Duplicate localization ID: ${row[0]}`);
    translations.set(row[0], row);
  }
  const langs = { zhCN: "<Chinese>", en: "<English>", ru: "<Russian>", ja: "<Japanese>" };
  for (const lang of Object.values(langs))
    assert(header.includes(lang), `Missing CSV language: ${lang}`);
  const vehicles = {},
    changes = [],
    unresolved = [];
  const issue = (id, type, detail) => unresolved.push({ id, type, ...detail });
  const sourcePaths = Object.values(PATHS).filter((p) => p !== "version");
  for (const id of ids) {
    const cost = costs[id] && typeof costs[id] === "object" ? costs[id] : null;
    const tag = tags[id] || null,
      pos = positions.get(id) || [],
      local = locals.get(id) || [];
    const tagCountries = Object.entries(tag?.tags || {})
      .filter(([key, value]) => value === true && ranks.country.c.includes(key))
      .map(([key]) => key.replace(/^country_/, ""));
    const countryEvidence = {
      wpcost: cost?.country ?? null,
      shop: pos.map((p) => `country_${p.country}`),
      unittags: tagCountries.map((c) => `country_${c}`),
    };
    const countries = unique(
      [
        cost?.country?.replace(/^country_/, ""),
        ...pos.map((p) => p.country),
        ...tagCountries,
      ].filter(Boolean),
    );
    const country = countries.length === 1 ? countries[0] : null;
    if (countries.length > 1)
      issue(id, "country-conflict", { values: countries, sources: countryEvidence });
    const rankValues = unique(
      [integer(cost?.rank), ...pos.map((p) => p.rank)].filter((v) => v !== null),
    );
    const rank = rankValues.length === 1 ? rankValues[0] : null;
    if (rankValues.length > 1) issue(id, "rank-conflict", { values: rankValues });
    const categories = unique(pos.map((p) => p.category));
    let category = categories.length === 1 ? categories[0] : null;
    const expectedType = {
      ground: "tank",
      aviation: "aircraft",
      helicopters: "helicopter",
      ships: "ship",
      boats: "ship",
    }[category];
    if (expectedType && tag?.type && expectedType !== tag.type) {
      issue(id, "category-type-conflict", { shop: category, unittagsType: tag.type });
      category = null;
    }
    if (categories.length > 1) issue(id, "category-conflict", { values: categories });
    if (pos.length > 1) issue(id, "multiple-shop-positions", { positions: pos });
    const prereq = prerequisite(cost, pos);
    if (prereq.status === "conflict") issue(id, "prerequisite-conflict", { values: prereq });
    if (!cost) issue(id, "missing-wpcost", {});
    if (!tag) issue(id, "missing-unittags", {});
    if (!pos.length) issue(id, "missing-shop-position", {});
    if (prereq.status === "unknown") issue(id, "prerequisite-not-specified", {});
    const key = `${id}_shop`,
      text = translations.get(key);
    const names = Object.fromEntries(
      Object.entries(langs).map(([lang, col]) => [lang, text?.[header.indexOf(col)] || null]),
    );
    const missingNames = Object.keys(names).filter((k) => names[k] === null);
    if (missingNames.length)
      issue(id, "missing-localized-shop-name", { key, languages: missingNames });
    const brFields = {
      ab: "economicRankArcade",
      rb: "economicRankHistorical",
      sb: "economicRankSimulation",
      trb: "economicRankTankHistorical",
      tsb: "economicRankTankSimulation",
    };
    const br = Object.fromEntries(
      Object.entries(brFields).map(([mode, field]) => [mode, integer(cost?.[field])]),
    );
    const flags = Object.fromEntries(
      Object.entries(cost || {}).filter(([k]) =>
        [
          "showOnlyWhenBought",
          "showOnlyWhenResearch",
          "showOnlyWhenAvailableForPurchase",
          "reqFeature",
          "hideFeature",
          "gift",
          "isClanVehicle",
        ].includes(k),
      ),
    );
    const fact = {
      id,
      country,
      category,
      rank,
      unitClass: cost?.unitClass ?? null,
      unitMoveType: cost?.unitMoveType ?? null,
      typeTags: Object.entries(tag?.tags || {})
        .filter(([k, v]) => k.startsWith("type_") && v === true)
        .map(([k]) => k),
      br,
      rp: integer(cost?.reqExp),
      silverCost: integer(cost?.value),
      prerequisite: prereq,
      names,
      nameKey: text ? key : null,
      shopPositions: pos,
      releaseDate: tag?.releaseDate ?? null,
      visibility: {
        wpcost: flags,
        shop: pos.map((p) => p.flags),
        hideBrForVehicle: tag?.tags?.hideBrForVehicle ?? null,
      },
      inWpcost: !!cost,
      inShop: pos.length > 0,
      inUnittags: !!tag,
      sourceKind: "datamine",
      sourceSha256: cost ? sources[PATHS.costs].sha256 : null,
      sources: sourcePaths,
    };
    vehicles[id] = fact;
    if (!local.length)
      changes.push({ id, type: pos.length ? "new-shop-vehicle" : "new-wpcost-only-candidate" });
    if (
      local.some(
        (p) =>
          p.source === "trees" &&
          p.side === "special" &&
          pos.length === 1 &&
          p.column !== pos[0].column,
      )
    )
      changes.push({
        id,
        type: "column-coordinate-system-difference",
        note: "baseline special-side column versus absolute shop column; not a confirmed move",
      });
    if (local.length && !cost)
      changes.push({ id, type: "absent-from-pinned-wpcost", removedConfirmed: false });
    if (local.length && !pos.length)
      changes.push({ id, type: "absent-from-pinned-shop", removedConfirmed: false });
    for (const prev of local) {
      const location = {};
      for (const f of ["country", "category", "rank", "column", "group"]) {
        // Wiki special columns are relative to their own side; shop columns are absolute.
        if (f === "column" && prev.source === "trees" && prev.side === "special") continue;
        const next =
          f === "column" || f === "group" ? (pos.length === 1 ? pos[0][f] : undefined) : fact[f];
        if (own(prev, f) && next != null && prev[f] !== next)
          location[f] = { before: prev[f], after: next };
        if (
          f === "group" &&
          own(prev, "group") &&
          prev.group !== null &&
          pos.length === 1 &&
          pos[0].group === null
        )
          location.group = { before: prev.group, after: null };
      }
      if (Object.keys(location).length)
        changes.push({ id, type: "structure-difference", baseline: prev.source, fields: location });
      const diffs = {};
      for (const [lang, field] of Object.entries({
        zhCN: "nameZhCN",
        en: "nameEn",
        ru: "nameRu",
        ja: "nameJa",
      }))
        if (prev.unit[field] != null && names[lang] != null && prev.unit[field] !== names[lang])
          diffs[`names.${lang}`] = { before: prev.unit[field], after: names[lang] };
      if (prev.silverCost != null && fact.silverCost != null && prev.silverCost !== fact.silverCost)
        diffs.silverCost = { before: prev.silverCost, after: fact.silverCost };
      for (const [field, before, after] of [
        ["rp", prev.unit.rp, fact.rp],
        [
          "prerequisite",
          prev.unit.req,
          prereq.status === "exact"
            ? prereq.id
            : prereq.status === "explicit-none"
              ? null
              : undefined,
        ],
        ...Object.keys(br).map((mode) => [`br.${mode}`, prev.unit.br?.[mode], br[mode]]),
      ])
        if (
          before !== undefined &&
          after !== undefined &&
          (after !== null || field === "prerequisite") &&
          stable(before) !== stable(after)
        )
          diffs[field] = { before, after };
      if (
        prev.source === "research" &&
        prev.unit.rp !== undefined &&
        fact.rp !== null &&
        prev.unit.rp !== fact.rp
      )
        diffs.rp = { before: prev.unit.rp, after: fact.rp };
      if (Object.keys(diffs).length)
        changes.push({ id, type: "field-difference", baseline: prev.source, fields: diffs });
    }
  }
  // Validate links without assuming ordering-derived prerequisites.
  for (const [id, fact] of Object.entries(vehicles)) {
    const parent = fact.prerequisite.id;
    if (!parent) continue;
    if (!vehicles[parent]?.inWpcost) issue(id, "missing-prerequisite-target", { target: parent });
    else if (fact.country && vehicles[parent].country && fact.country !== vehicles[parent].country)
      issue(id, "cross-country-prerequisite", { target: parent });
    if (parent === id) issue(id, "self-prerequisite", {});
  }
  for (const id of ids) {
    const path = new Set();
    let current = id;
    while (current && vehicles[current]) {
      if (path.has(current)) {
        issue(id, "prerequisite-cycle", { path: [...path, current] });
        break;
      }
      path.add(current);
      current = vehicles[current].prerequisite.id;
    }
  }
  const counts = (entries) =>
    Object.fromEntries(
      unique(entries)
        .sort()
        .map((k) => [k, entries.filter((v) => v === k).length]),
    );
  const values = Object.values(vehicles);
  return {
    schemaVersion: 1,
    commit: COMMIT,
    gameVersion: GAME_VERSION,
    checkedAt: readAt,
    parserVersion: PARSER_VERSION,
    sourceKind: "datamine",
    candidate: true,
    sources,
    inputProofs,
    acquisition: {
      mode: "verified-local-sources",
      networkRequests: 0,
      networkGaps: [],
      http404: [],
      missingLocalSources: [],
    },
    rules: {
      brEncoding: "raw-economic-rank-integer-steps",
      missingReqExp: "null; no inferred zero",
      prerequisite: "explicit wpcost/shop only; never inferred from order",
      nameKey: "exact <id>_shop; no cross-vehicle fallback",
      removal: "absence is a difference, not confirmed game removal",
      recentlyReleasedUnitConsideredNewDays: integer(ranks.recentlyReleasedUnitConsideredNewDays),
    },
    vehicles,
    changes,
    unresolved,
    coverage: {
      baselineVehicles: locals.size,
      vehicles: ids.length,
      inWpcost: values.filter((v) => v.inWpcost).length,
      inShop: values.filter((v) => v.inShop).length,
      baselineMatchedWpcost: [...locals.keys()].filter((id) => vehicles[id].inWpcost).length,
      categories: counts(values.map((v) => v.category || "unknown")),
      changes: counts(changes.map((v) => v.type)),
      unresolved: counts(unresolved.map((v) => v.type)),
      missing: {
        rp: values.filter((v) => v.rp === null).length,
        silverCost: values.filter((v) => v.silverCost === null).length,
        names: values.filter((v) => Object.values(v.names).some((n) => n === null)).length,
      },
    },
  };
}

function comparable(value) {
  const result = structuredClone(value);
  delete result.checkedAt;
  for (const proof of Object.values(result.sources)) delete proof.readAt;
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let sourceCache;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--source-cache") {
      assert(args[i + 1] && !args[i + 1].startsWith("--"), "Missing --source-cache directory");
      sourceCache = resolve(args[++i]);
    } else
      assert(
        ["--check", "--self-test"].includes(args[i]),
        "Usage: node scripts/reconcile-datamine-vehicles.mjs [--source-cache <directory>] [--check|--self-test]",
      );
  }
  if (args.includes("--self-test")) {
    assert.deepEqual(parseCsv('"id";"a;""b""\nc"\r\n'), [["id", 'a;"b"\nc']]);
    assert.throws(() => parseCsv('"unterminated'));
    assert.equal(prerequisite({ reqAir: "a" }, [{ reqAir: "b" }]).status, "conflict");
    assert.equal(prerequisite({}, []).status, "unknown");
    assert.equal(prerequisite({}, [{ reqAir: "" }]).status, "explicit-none");
    assert.equal(prerequisite({ reqAir: "a" }, [{ reqAir: null }]).id, "a");
    console.log(
      "CSV escaping/multiline and explicit/unknown/conflicting prerequisite checks passed.",
    );
  } else {
    const result = await generate(sourceCache).catch((error) => {
      if (error.diagnostics) console.error(JSON.stringify(error.diagnostics));
      throw error;
    });
    if (args.includes("--check")) {
      const stored = json(await readFile(OUTPUT));
      assert.deepEqual(
        comparable(result),
        comparable(stored),
        "Candidate facts differ; regenerate explicitly",
      );
      console.log("Offline replay matches candidate facts (read timestamps excluded).");
    } else {
      await mkdir(dirname(OUTPUT), { recursive: true });
      const temp = `${OUTPUT}.${process.pid}.next`;
      await writeFile(temp, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o644 });
      await rename(temp, OUTPUT);
    }
    console.log(JSON.stringify(result.coverage, null, 2));
  }
}
