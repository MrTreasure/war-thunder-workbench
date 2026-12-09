import { sha256, normalizePath } from "./datamine-loadout-source.mjs";
export const array = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const clean = (s) => (s || "").normalize("NFKC").replace(/\s+/gu, " ").trim();
export const legacyOptionKey = (o) =>
  "o1:" +
  sha256(
    JSON.stringify([clean(o.name), o.count ?? 1, o.source || "", o.weightKg, o.imageUrl || ""]),
  );
const legacyPresetKey = (p) =>
  JSON.stringify(p.items.map((i) => [clean(i.name), i.count, i.source || ""]));
const ptr = (s) => String(s).replaceAll("~", "~0").replaceAll("/", "~1");
function records(value, pointer) {
  return array(value).map((raw, i) => ({
    raw,
    pointer: Array.isArray(value) ? `${pointer}/${i}` : pointer,
  }));
}
const keyId = (vehicle, slot, name) => `dm1:${vehicle}:${slot}:${name}`;
const composition = (value) =>
  Object.entries(value || {})
    .filter(([, v]) => typeof v === "number")
    .map(([key, count]) => ({
      key,
      count,
      countBasis: "configuration-entry; container counts are not projectile counts",
    }));
function rules(raw, pointer, match) {
  const result = [];
  for (const [key, value] of Object.entries(raw || {}))
    if (match.test(key)) result.push({ sourcePointer: `${pointer}/${ptr(key)}`, key, value });
  return result;
}
function weapons(raw, pointer, path) {
  return records(raw.Weapon, `${pointer}/Weapon`).map(({ raw: w, pointer: p }) => ({
    sourcePath: path,
    sourcePointer: p,
    blk: w.blk ?? null,
    path: w.blk ? normalizePath(w.blk) : null,
    trigger: w.trigger ?? null,
    count: typeof w.bullets === "number" ? w.bullets : null,
    countBasis:
      typeof w.bullets === "number"
        ? "Weapon.bullets; ammunition count, not container quantity"
        : null,
    raw: w,
  }));
}
function massFields(raw, pointer = "") {
  const result = [];
  for (const [key, value] of Object.entries(raw || {})) {
    const p = `${pointer}/${ptr(key)}`;
    if (typeof value === "number" && /^mass(?:_|$)|weight|massKg/iu.test(key))
      result.push({ sourcePointer: p, key, value });
    else if (value && typeof value === "object") result.push(...massFields(value, p));
  }
  return result;
}
export function parseVehicle(
  id,
  economy,
  old,
  fm,
  presetSources,
  costPath,
  assetSources = new Map(),
  localization = new Map(),
) {
  const issues = [];
  const sourcePath = fm.proof?.path ?? costPath;
  const custom = economy?.weapons?.custom_presets;
  const customSlots = array(custom?.slot);
  const byIndex = new Map(customSlots.filter((s) => s.index != null).map((s) => [s.index, s]));
  const result = {
    sourceKind: "datamine",
    source:
      fm.proof?.url ??
      `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/5359b9a676cdc6ac6b055a26423a4291d198210b/${costPath}`,
    sourceSha256: fm.proof?.sha256 ?? null,
    sources: [costPath, ...(fm.proof ? [sourcePath] : [])],
    legacy: old
      ? {
          source: old.source ?? null,
          checkedAt: old.checkedAt ?? null,
          htmlSha256: old.htmlSha256 ?? null,
          parserVersion: old.parserVersion ?? null,
          status: old.status,
          hardpoints: old.hardpoints || [],
          limits: old.limits || [],
          compatibility: (old.compatibility || []).map((o) => ({
            optionId: o.optionId,
            weaponId: o.weaponId ?? null,
            name: o.name,
            count: o.count ?? null,
            weightKg: o.weightKg ?? null,
            stations: o.stations,
            identity: legacyOptionKey(o),
          })),
          presets: (old.presets || []).map((p) => ({
            id: p.id,
            label: p.label,
            identity: legacyPresetKey(p),
            items: p.items.map((i) => ({
              name: i.name,
              count: i.count,
              weaponId: i.weaponId ?? null,
            })),
          })),
        }
      : null,
    status: fm.data ? "parsed" : "source-unavailable",
    hardpoints: [],
    presets: [],
    weaponFacts: {},
    limits: {},
    migration: { options: [], hardpoints: [], presets: [], differences: [] },
    issues,
  };
  const f = fm.data || {};
  const slots = f.WeaponSlots || {};
  for (const key of [
    "maxloadMass",
    "maxloadMassLeftConsoles",
    "maxloadMassRightConsoles",
    "maxDisbalance",
  ])
    result.limits[key] =
      typeof slots[key] === "number"
        ? { value: slots[key], unit: "kg", sourcePath, sourcePointer: `/WeaponSlots/${key}` }
        : null;
  result.customPresets = custom
    ? { sourcePath: costPath, sourcePointer: `/${ptr(id)}/weapons/custom_presets`, raw: custom }
    : null;
  result.commonWeapons = f.commonWeapons
    ? { sourcePath, sourcePointer: "/commonWeapons", raw: f.commonWeapons }
    : null;
  for (const { raw: s, pointer: sp } of records(slots.WeaponSlot, "/WeaponSlots/WeaponSlot")) {
    const index = s.index ?? null,
      c = byIndex.get(index);
    if (index === null)
      issues.push({ kind: "missing-explicit-slot-id", sourcePath, sourcePointer: sp });
    const point = {
      slotId: index,
      displayNumber: s.label ?? s.number ?? null,
      tier: s.tier ?? null,
      order: s.order ?? null,
      side: ["left", "right", "center"].includes(s.side) ? s.side : null,
      builtIn: !c && s.tier == null,
      sourcePath,
      sourcePointer: sp,
      raw: Object.fromEntries(Object.entries(s).filter(([k]) => k !== "WeaponPreset")),
      options: [],
    };
    for (const { raw: p, pointer: pp } of records(s.WeaponPreset, `${sp}/WeaponPreset`)) {
      if (!p.name) {
        issues.push({ kind: "missing-explicit-option-name", sourcePath, sourcePointer: pp });
        continue;
      }
      const cp = c?.[p.name];
      point.options.push({
        id: keyId(id, index, p.name),
        name: p.name,
        sourcePath,
        sourcePointer: pp,
        weapons: weapons(p, pp, sourcePath),
        composition: cp ? composition(cp) : null,
        compositionSource: cp
          ? {
              sourcePath: costPath,
              sourcePointer: `/${ptr(id)}/weapons/custom_presets/slot${Array.isArray(custom.slot) ? `/${customSlots.indexOf(c)}` : ""}/${ptr(p.name)}`,
            }
          : null,
        dependencies: rules(p, pp, /depend|reqModification/iu),
        exclusions: rules(p, pp, /excl|block|forbid|incompat|bann|baned/iu),
        raw: p,
      });
      if (c && !cp)
        issues.push({
          kind: "flightmodel-option-absent-from-cost-custom-slot",
          slotId: index,
          name: p.name,
        });
    }
    const unique = new Map();
    for (const option of point.options) {
      const key = JSON.stringify(option.raw);
      if (unique.has(key)) {
        const first = unique.get(key);
        first.additionalSourcePointers ??= [];
        first.additionalSourcePointers.push(option.sourcePointer);
        issues.push({
          kind: "duplicate-identical-option",
          slotId: index,
          name: option.name,
          sourcePath,
          sourcePointer: option.sourcePointer,
        });
      } else unique.set(key, option);
    }
    point.options = [...unique.values()];
    const names = new Map();
    for (const o of point.options) names.set(o.name, (names.get(o.name) || 0) + 1);
    for (const o of point.options)
      if (names.get(o.name) > 1) {
        o.id += ":" + sha256(JSON.stringify(o.raw)).slice(0, 16);
        o.identityConflict = true;
        issues.push({
          kind: "conflicting-explicit-option-name",
          slotId: index,
          name: o.name,
          sourcePath,
          sourcePointer: o.sourcePointer,
        });
      }
    if (c)
      for (const name of Object.keys(c).filter((k) => k !== "index"))
        if (!point.options.some((p) => p.name === name))
          issues.push({ kind: "cost-option-absent-from-flightmodel-slot", slotId: index, name });
    result.hardpoints.push(point);
  }
  for (const c of customSlots)
    if (!result.hardpoints.some((p) => p.slotId === c.index))
      issues.push({ kind: "cost-slot-absent-from-flightmodel", slotId: c.index });
  for (const { raw: p, pointer: pp } of records(
    f.weapon_presets?.preset,
    "/weapon_presets/preset",
  )) {
    const path = p.blk ? normalizePath(p.blk) : null,
      asset = presetSources.get(path),
      cost = economy?.weapons?.[p.name];
    if (asset?.proof) result.sources.push(path);
    const raw = asset?.data ?? null;
    result.presets.push({
      id: `dm1:${id}:preset:${p.name}`,
      name: p.name,
      sourcePath: path,
      sourcePointer: pp,
      referenceSourcePath: sourcePath,
      slots: raw?.WeaponSlots ?? raw?.WeaponSlot ?? raw?.Weapon ?? null,
      composition: cost?.sum_weapons ? composition(cost.sum_weapons) : null,
      compositionSource: cost?.sum_weapons
        ? { sourcePath: costPath, sourcePointer: `/${ptr(id)}/weapons/${ptr(p.name)}/sum_weapons` }
        : null,
      raw,
      status: raw ? "parsed" : "source-unavailable",
      reference: p,
    });
    if (!raw)
      issues.push({
        kind: "preset-source-unavailable",
        name: p.name,
        path,
        error: asset?.error ?? "no-explicit-blk",
        statusCode: asset?.status ?? null,
        failureKind:
          asset?.status === 404
            ? "source-404"
            : asset?.code === "ABSENT"
              ? "offline-missing"
              : "network-or-request-error",
      });
  }
  // Economy presets are explicit candidates even when the flightmodel reference is absent.
  for (const [name, cost] of Object.entries(economy?.weapons || {}))
    if (cost.sum_weapons && !result.presets.some((p) => p.name === name)) {
      result.presets.push({
        id: `dm1:${id}:preset:${name}`,
        name,
        sourcePath: costPath,
        sourcePointer: `/${ptr(id)}/weapons/${ptr(name)}`,
        slots: null,
        composition: composition(cost.sum_weapons),
        compositionSource: {
          sourcePath: costPath,
          sourcePointer: `/${ptr(id)}/weapons/${ptr(name)}/sum_weapons`,
        },
        raw: cost,
        status: "economy-only",
        reference: null,
      });
      issues.push({ kind: "economy-preset-without-flightmodel-reference", name });
    }
  const weaponPaths = new Set(
    result.hardpoints
      .flatMap((p) => p.options.flatMap((o) => o.weapons.map((w) => w.path)))
      .filter(Boolean),
  );
  for (const path of weaponPaths) {
    const asset = assetSources.get(path);
    if (!asset?.proof) continue;
    const raw = asset.data;
    result.sources.push(path);
    // Exact fields retained; a launcher/container mass is never presented as projectile mass.
    result.weaponFacts[path] = {
      sourcePath: path,
      sourceSha256: asset.proof.sha256,
      massFields: massFields(raw),
    };
  }
  for (const point of result.hardpoints)
    for (const option of point.options)
      for (const weapon of option.weapons) {
        if (!weapon.path) continue;
        const key =
          "weapons/" +
          weapon.path
            .split("/")
            .at(-1)
            .replace(/\.blkx$/u, "");
        const label = localization.get(key);
        if (label) {
          weapon.localization = { key, ...label };
          result.sources.push(label.sourcePath);
        }
      }
  result.sources = [...new Set(result.sources)];
  reconcile(result);
  return result;
}
function reconcile(v) {
  const old = v.legacy;
  if (!old) {
    v.migration.differences.push({ kind: "no-legacy-loadouts" });
    return;
  }
  const options = v.hardpoints
    .filter((p) => !p.builtIn)
    .flatMap((p) => p.options.map((o) => ({ ...o, slotId: p.slotId })));
  const token = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/gu, "");
  for (const o of old.compatibility || []) {
    const label = clean(o.name).replace(/^\d+\s*×\s*/u, "");
    const candidates = options.filter((n) =>
      n.weapons.some(
        (w) =>
          (w.localization?.nameEn && clean(w.localization.nameEn) === label) ||
          (o.weaponId &&
            w.blk &&
            token(
              w.blk
                .split("/")
                .at(-1)
                .replace(/\.blkx?$/u, ""),
            ) === token(o.weaponId)),
      ),
    );
    v.migration.options.push({
      legacyIdentity: o.identity,
      legacyOptionId: o.optionId,
      legacyWeaponId: o.weaponId ?? null,
      status: candidates.length ? "identifier-candidates" : "unmatched",
      verifiedTargets: [],
      candidateTargets: candidates.map((c) => ({
        id: c.id,
        slotId: c.slotId,
        basis: c.weapons.some((w) => clean(w.localization?.nameEn) === label)
          ? "exact-game-localization-label; quantity-and-station-unverified"
          : "filename-token-equality-only",
      })),
      requiresReview: true,
    });
  }
  for (const p of old.hardpoints || [])
    v.migration.hardpoints.push({
      legacyId: p.id,
      legacyLabel: p.label,
      legacySide: p.side ?? null,
      status: "unresolved",
      verifiedSlotId: null,
      reason:
        "Legacy table labels are not proven configuration slot IDs; tier/order are separate fields.",
    });
  for (const p of old.presets || [])
    v.migration.presets.push({
      legacyIdentity: p.identity,
      legacyId: p.id,
      status: "unresolved",
      verifiedTargets: [],
      requiresReview: true,
    });
  const limitKeys = { "max-weight": "maxloadMass", "wing-max-difference": "maxDisbalance" };
  for (const oldLimit of old.limits || []) {
    const key = limitKeys[oldLimit.id];
    if (key && v.limits[key] && oldLimit.value !== v.limits[key].value)
      v.migration.differences.push({
        kind: "limit-changed",
        legacyId: oldLimit.id,
        legacyValue: oldLimit.value,
        currentKey: key,
        currentValue: v.limits[key].value,
        unit: "kg",
      });
    if (oldLimit.id === "wing-maximum")
      for (const key of ["maxloadMassLeftConsoles", "maxloadMassRightConsoles"])
        if (v.limits[key] && oldLimit.value !== v.limits[key].value)
          v.migration.differences.push({
            kind: "limit-changed",
            legacyId: oldLimit.id,
            legacyValue: oldLimit.value,
            currentKey: key,
            currentValue: v.limits[key].value,
            unit: "kg",
          });
  }
  v.migration.differences.push({
    kind: "structure-comparison",
    legacyHardpoints: old.hardpoints?.length || 0,
    gameSlots: v.hardpoints.filter((p) => !p.builtIn).length,
    legacyOptions: old.compatibility?.length || 0,
    gameSlotOptions: options.length,
    legacyPresets: old.presets?.length || 0,
    gamePresets: v.presets.length,
  });
  for (const m of v.migration.options.filter((o) => o.status === "unmatched"))
    v.migration.differences.push({
      kind: "legacy-option-unmatched",
      legacyIdentity: m.legacyIdentity,
      legacyWeaponId: m.legacyWeaponId,
      reason:
        "No proven identity mapping; may be renamed, removed, or structurally different. Do not auto-replace.",
    });
}
export function summarize(vehicles, unresolved, sources) {
  const all = Object.values(vehicles),
    points = all.flatMap((v) => v.hardpoints),
    opts = points.flatMap((p) => p.options);
  return {
    vehicles: all.length,
    flightmodelsParsed: all.filter((v) => v.status === "parsed").length,
    legacyVehicles: all.filter((v) => v.legacy).length,
    vehiclesWithConfigurableSlots: all.filter((v) => v.hardpoints.some((p) => !p.builtIn)).length,
    slots: points.length,
    slotOptions: opts.length,
    presets: all.reduce((n, v) => n + v.presets.length, 0),
    presetSourcesParsed: all.reduce(
      (n, v) => n + v.presets.filter((p) => p.status === "parsed").length,
      0,
    ),
    unknownDisplayNumbers: points.filter((p) => p.displayNumber == null && !p.builtIn).length,
    unknownSides: points.filter((p) => p.side == null && !p.builtIn).length,
    legacyOptions: all.reduce((n, v) => n + (v.legacy?.compatibility?.length || 0), 0),
    verifiedAutomaticMigrations: 0,
    legacyUnmatchedOptions: all.reduce(
      (n, v) => n + v.migration.options.filter((o) => o.status === "unmatched").length,
      0,
    ),
    legacyIdentifierCandidates: all.reduce(
      (n, v) => n + v.migration.options.filter((o) => o.status === "identifier-candidates").length,
      0,
    ),
    changedLimitFields: all.reduce(
      (n, v) => n + v.migration.differences.filter((d) => d.kind === "limit-changed").length,
      0,
    ),
    sources: Object.keys(sources).length,
    sourceCoverage: {
      complete: !unresolved.some((i) =>
        /source-unavailable|source-404|source-absent|network-error|offline-missing/u.test(i.kind),
      ),
      sourceAbsent: unresolved.filter((i) => i.kind.endsWith("source-absent")).length,
      source404: unresolved.filter(
        (i) => i.kind.endsWith("source-404") || i.failureKind === "source-404",
      ).length,
      offlineMissing: unresolved.filter(
        (i) => i.kind.endsWith("offline-missing") || i.failureKind === "offline-missing",
      ).length,
      networkErrors: unresolved.filter(
        (i) => i.kind.endsWith("network-error") || i.failureKind === "network-or-request-error",
      ).length,
    },
    unresolved: unresolved.length,
    unresolvedByKind: Object.fromEntries(
      [...new Set(unresolved.map((i) => i.kind))]
        .sort()
        .map((k) => [k, unresolved.filter((i) => i.kind === k).length]),
    ),
  };
}
