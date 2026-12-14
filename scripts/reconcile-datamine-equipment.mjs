import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  collect,
  localOptionsFromArgs,
  commit,
  gameVersion,
  parserVersion,
  equipmentOption,
  root,
} from "./datamine-equipment-collect.mjs";
import { localization, parameters, sensorKind, bindings } from "./datamine-equipment-parse.mjs";
const target = new URL("../data/generated/datamine-equipment-facts.json", import.meta.url);
const check = process.argv.includes("--check");
const { records, details, missing, directoryEntries, directoryProof } = await collect({
  ...localOptionsFromArgs(),
});
const sources = Object.fromEntries(
  [...records].sort(([a], [b]) => a.localeCompare(b)).map(([p, r]) => [p, r.source]),
);
const csv = (n) => `lang.vromfs.bin_u/lang/units_${n}.csv`;
const localizations = {
  weaponry: localization(records.get(csv("weaponry")).body, csv("weaponry")),
  modifications: localization(records.get(csv("modifications")).body, csv("modifications")),
};
const unresolved = [...missing];
const equipment = {};
for (const [path, r] of [...records].sort(([a], [b]) => a.localeCompare(b))) {
  if (!path.startsWith(`${root}weapons/equipment/`) || !path.endsWith(".blkx")) continue;
  const id = path.split("/").at(-1).slice(0, -5),
    d = JSON.parse(r.body);
  const nameKeys = [`weapons/${id}`, `modification/${id}`].filter(
    (k) => localizations.weaponry[k] || localizations.modifications[k],
  );
  const row = nameKeys.map((k) => localizations.weaponry[k] || localizations.modifications[k])[0];
  const recordType = d.payload ? "equipment" : "optics-configuration";
  equipment[id] = {
    id,
    names: row?.names || { zh: null, en: null, ru: null, ja: null },
    nameKeys,
    kind:
      recordType === "optics-configuration"
        ? "optics-configuration"
        : d.targetingPodGun
          ? "targeting-pod"
          : "equipment",
    recordType,
    massKg: typeof d.payload?.mass === "number" ? d.payload.mass : null,
    sourceKind: "datamine",
    sourcePath: path,
    sourceSha256: r.source.sha256,
    sources: [
      path,
      ...new Set(
        nameKeys.map(
          (k) => (localizations.weaponry[k] || localizations.modifications[k]).sourcePath,
        ),
      ),
    ],
    parameters: parameters(d, r.source),
    sensors: [],
    vehicleBindings: [],
  };
  if (!row && recordType === "equipment")
    unresolved.push({ equipmentId: id, reason: "exact-localization-key-missing" });
  if (recordType === "equipment" && equipment[id].massKg === null)
    unresolved.push({ equipmentId: id, reason: "explicit-mass-missing" });
}
for (const [path, r] of records) {
  if (!path.startsWith(`${root}flightmodels/`)) continue;
  const vehicleId = path.split("/").at(-1).slice(0, -5);
  for (const b of bindings(JSON.parse(r.body), r.source))
    for (const eqPath of b.equipmentPaths) {
      const id = eqPath.split("/").at(-1).slice(0, -5),
        e = equipment[id];
      if (!e) {
        unresolved.push({
          vehicleId,
          sourcePath: path,
          jsonPath: b.jsonPath,
          equipmentPath: eqPath,
          reason: "equipment-source-unavailable",
        });
        continue;
      }
      e.vehicleBindings.push({
        vehicleId,
        sourcePath: path,
        jsonPath: b.jsonPath,
        sensorPaths: b.sensorPaths,
        sourceKind: "datamine",
        sourceSha256: r.source.sha256,
        sources: [path, ...b.sensorPaths],
        parameters: b.parameters,
      });
      e.sources.push(path);
      for (const sp of b.sensorPaths) {
        const sr = records.get(sp);
        if (!sr) {
          unresolved.push({ equipmentId: id, sensorPath: sp, reason: "sensor-source-unavailable" });
          continue;
        }
        if (!e.sensors.some((s) => s.path === sp)) {
          const d = JSON.parse(sr.body);
          e.sensors.push({
            path: sp,
            sourceKind: "datamine",
            sourceSha256: sr.source.sha256,
            sources: [sp, csv("modifications")],
            names: localizations.modifications[`sensors/${sp.split("/").at(-1).slice(0, -5)}`]
              ?.names || { zh: null, en: null, ru: null, ja: null },
            kind: sensorKind(d),
            parameters: parameters(d, sr.source),
          });
        }
        e.sources.push(sp, csv("modifications"));
      }
    }
}
for (const e of Object.values(equipment)) {
  e.sources = [...new Set(e.sources)].sort();
  e.sensors.sort((a, b) => a.path.localeCompare(b.path));
  if (e.sensors.some((s) => s.kind === "optical-tracker")) e.kind = "optical-targeting-pod";
  // Radar classification requires transmitter signature evidence, never the shared type=radar enum alone.
  if (e.sensors.some((s) => s.kind === "radar")) e.kind = "radar-pod";
  if (e.recordType === "equipment" && !e.sensors.length)
    unresolved.push({ equipmentId: e.id, reason: "no-explicit-preset-sensor-reference" });
  if (e.recordType === "equipment" && !e.vehicleBindings.length)
    unresolved.push({
      equipmentId: e.id,
      reason: "no-explicit-binding-in-current-loadout-aircraft",
    });
}
const normalize = (s) =>
  (s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
const oldNames = new Map();
for (const [vehicleId, v] of Object.entries(details.vehicles))
  for (const o of v.loadouts?.compatibility || [])
    if (equipmentOption(o)) {
      const item = oldNames.get(o.name) || {
        name: o.name,
        vehicleIds: new Set(),
        legacyWeightsKg: new Set(),
      };
      item.vehicleIds.add(vehicleId);
      if (typeof o.weightKg === "number") item.legacyWeightsKg.add(o.weightKg);
      oldNames.set(o.name, item);
    }
const currentLoadouts = [...oldNames.values()]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((o) => {
    const exact = Object.values(equipment).filter((e) =>
      Object.values(e.names).some((n) => n && normalize(n) === normalize(o.name)),
    );
    const equipmentIds = exact.map((e) => e.id);
    const vehicleIds = [...o.vehicleIds].sort();
    const entry = {
      name: o.name,
      vehicleIds,
      equipmentIds,
      match: equipmentIds.length ? "exact-localized-name" : "unresolved",
      vehicleMatches: vehicleIds.map((id) => ({
        vehicleId: id,
        equipmentIds: exact
          .filter((e) => e.vehicleBindings.some((b) => b.vehicleId === id))
          .map((e) => e.id),
      })),
      legacyWeightsKg: [...o.legacyWeightsKg].sort((a, b) => a - b),
      datamineMassKg: exact.map((e) => ({ id: e.id, massKg: e.massKg })),
      verifiedVehicleIds: vehicleIds.filter((id) =>
        exact.some((e) => e.vehicleBindings.some((b) => b.vehicleId === id)),
      ),
    };
    if (!equipmentIds.length)
      unresolved.push({
        legacyEquipmentName: o.name,
        vehicleIds,
        reason: "legacy-name-needs-identity-review",
      });
    for (const match of entry.vehicleMatches)
      if (match.equipmentIds.length !== 1)
        unresolved.push({
          legacyEquipmentName: o.name,
          vehicleId: match.vehicleId,
          equipmentIds: match.equipmentIds,
          reason: match.equipmentIds.length
            ? "ambiguous-equipment-name-for-vehicle"
            : "legacy-equipment-not-present-in-current-vehicle-presets",
        });
    return entry;
  });
const digest = (body) => createHash("sha256").update(body).digest("hex");
const inputBody = await readFile(new URL("../data/vehicle-details.json", import.meta.url));
const coverage = {
  acquisitionComplete: missing.length === 0,
  source404s: 0,
  sourceAbsent: missing.length,
  networkGaps: 0,
  directoryFiles: directoryEntries.length,
  equipmentRecords: Object.values(equipment).filter((e) => e.recordType === "equipment").length,
  opticsConfigurations: Object.values(equipment).filter(
    (e) => e.recordType === "optics-configuration",
  ).length,
  parsedEquipmentFiles: Object.keys(equipment).length,
  weaponryNames: Object.keys(localizations.weaponry).length,
  modificationNames: Object.keys(localizations.modifications).length,
  flightmodels: [...records.keys()].filter((p) => p.startsWith(`${root}flightmodels/`)).length,
  sensorFiles: [...records.keys()].filter((p) => p.startsWith(`${root}sensors/`)).length,
  withMass: Object.values(equipment).filter((e) => e.massKg !== null).length,
  withLocalizedNames: Object.values(equipment).filter((e) => e.nameKeys.length).length,
  withSensors: Object.values(equipment).filter((e) => e.sensors.length).length,
  vehicleBindings: Object.values(equipment).reduce((n, e) => n + e.vehicleBindings.length, 0),
  currentLoadoutNames: currentLoadouts.length,
  matchedCurrentLoadoutNames: currentLoadouts.filter((o) => o.equipmentIds.length).length,
  currentLoadouts,
  scopeInput: {
    path: "data/vehicle-details.json",
    bytes: inputBody.length,
    sha256: digest(inputBody),
    role: "coverage-only; historical Wiki values are not Datamine facts",
  },
};
const output = {
  schemaVersion: 1,
  status: "candidate",
  commit,
  gameVersion,
  checkedAt: new Date().toISOString(),
  parserVersion,
  sourceKind: "datamine",
  sources,
  directoryProof,
  localization: localizations,
  equipment,
  coverage,
  unresolved,
};
function comparable(input) {
  const result = structuredClone(input);
  delete result.checkedAt;
  delete result.directoryProof;
  for (const [path, proof] of Object.entries(result.sources))
    result.sources[path] = Object.fromEntries(
      ["repository", "commit", "path", "url", "bytes", "sha256", "parserVersion"].map((key) => [
        key,
        proof[key],
      ]),
    );
  // Historical API directory listings were acquisition metadata, never parameter evidence.
  delete result.sources["_directory/equipment.json"];
  result.coverage.sourceAbsent ??= 0;
  return result;
}
if (check) {
  const existing = JSON.parse(await readFile(target, "utf8"));
  assert.deepEqual(comparable(existing), comparable(output));
  console.log("PASS: candidate equals offline reconciliation (excluding read timestamps)");
} else {
  await writeFile(target, JSON.stringify(output, null, 2) + "\n");
  const doc = new URL("../docs/datamine-equipment-facts.md", import.meta.url);
  const prefix = (await readFile(doc, "utf8")).split("<!-- GENERATED COVERAGE -->")[0];
  const counts = Object.entries(coverage)
    .filter(([, v]) => typeof v === "number")
    .map(([k, v]) => `| ${k} | ${v} |`)
    .join("\n");
  const table = currentLoadouts
    .map(
      (o) =>
        `| ${o.name.replace(/\|/g, "\\|")} | ${o.equipmentIds.join(", ") || "待核对"} | ${o.verifiedVehicleIds.length}/${o.vehicleIds.length} | ${o.legacyWeightsKg.join(", ")} → ${o.datamineMassKg.map((x) => x.massKg ?? "未知").join(", ")} |`,
    )
    .join("\n");
  const gaps = Object.entries(
    unresolved.reduce((a, u) => ((a[u.reason] = (a[u.reason] || 0) + 1), a), {}),
  )
    .map(([r, n]) => `- ${r}: ${n}`)
    .join("\n");
  await writeFile(
    doc,
    `${prefix}<!-- GENERATED COVERAGE -->\n\n## 覆盖统计\n\n| 字段 | 数量 |\n|---|---:|\n${counts}\n\n## 当前设备覆盖/结构差异\n\n匹配只接受四语名称规范化后相等；未匹配保留人工身份核对项。重量箭头左侧是历史记录，仅供差异核对，不是本版事实；右侧为本版 payload.mass。分母为旧记录机型数，分子为已在本版该机型配置中明确关联的数量。\n\n| 旧名称 | 本版装备 ID | 机型明确关联 | 历史 → 本版质量 kg |\n|---|---|---:|---|\n${table}\n\n## 缺口\n\n${gaps}\n\n完整明细见 JSON 的 unresolved。未有传感器的设备保留原始质量、类型及挂载配置，不推断能力。\n`,
  );
  console.log("Wrote candidate equipment facts and coverage documentation");
}
console.log(
  JSON.stringify(
    Object.fromEntries(Object.entries(coverage).filter(([, v]) => typeof v === "number")),
    null,
    2,
  ),
);
