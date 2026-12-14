import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  parseWeaponParameters,
  normalizeWeaponName,
  parseWeaponGameVersion,
} from "./collect-datamine-weapons.mjs";
import { fetchDatamineJSON, fetchDatamineSource, datamineRepository } from "./datamine-source.mjs";
import { datamineWeaponSnapshot, datamineWeaponRows } from "../src/datamine-weapon-parameters.ts";
import { comparedMissile, selectComparedMissile } from "../src/loadout-weapon-details.ts";

const catalog = JSON.parse(await readFile("data/datamine-weapons.json", "utf8"));
const local = JSON.parse(await readFile("data/vehicle-details.json", "utf8"));
const { values } = parseArgs({
  options: { "verify-source-cache": { type: "boolean" }, "source-cache-dir": { type: "string" } },
});
const verifySourceCache = values["verify-source-cache"] === true;
assert.equal(catalog.schemaVersion, 1);
assert.match(catalog.commit, /^[a-f0-9]{40}$/u);
assert.equal(catalog.parserVersion, "datamine-weapons-v1");
assert.match(catalog.gameVersion, /^\d+\.\d+\.\d+\.\d+$/u);
const parameterShape = parseWeaponParameters({});
const parameterKeys = Object.keys(parameterShape).sort();
const booleanFields = ["radarActive", "datalink", "inertialNavigation", "lockAfterLaunch"];
const numberFields = ["motorDurationSeconds", "sustainDurationSeconds", "lockDistanceMetres"];
function validateSource(source, path) {
  assert.equal(source.repository, datamineRepository);
  assert.equal(source.commit, catalog.commit);
  assert.equal(source.path, path);
  assert.equal(
    source.url,
    `https://raw.githubusercontent.com/${datamineRepository}/${catalog.commit}/${path}`,
  );
  assert.equal(source.parserVersion, catalog.parserVersion);
  assert.match(source.sha256, /^[a-f0-9]{64}$/u);
  assert(Number.isSafeInteger(source.bytes) && source.bytes > 0);
  assert(Number.isFinite(Date.parse(source.checkedAt)));
}
validateSource(catalog.versionSource, "version");
if (verifySourceCache) {
  const version = await fetchDatamineSource("version", {
    commit: catalog.commit,
    parserVersion: catalog.parserVersion,
    offline: true,
    cacheDir: values["source-cache-dir"],
  });
  assert.deepEqual(version.source, catalog.versionSource);
  assert.equal(parseWeaponGameVersion(version.body, catalog.gameVersion), catalog.gameVersion);
}
const ids = new Set();
const paths = new Set(["version"]);
for (const entry of catalog.weapons) {
  assert(!ids.has(entry.id));
  ids.add(entry.id);
  assert(!paths.has(entry.path));
  paths.add(entry.path);
  assert(["available", "unknown"].includes(entry.status));
  assert.equal(typeof entry.weaponId, "string");
  assert(entry.weaponId.length > 0);
  assert.equal(normalizeWeaponName(entry.name), entry.name);
  assert.equal(entry.path, `aces.vromfs.bin_u/gamedata/weapons/rocketguns/${entry.id}.blkx`);
  const evidence = entry.mappingEvidence.localOptions[0];
  assert.equal(normalizeWeaponName(evidence.name), entry.name);
  assert.equal(evidence.weaponId, entry.weaponId);
  assert(
    local.vehicles[evidence.vehicleId].loadouts.compatibility.some(
      (option) =>
        option.weaponId === entry.weaponId && normalizeWeaponName(option.name) === entry.name,
    ),
  );
  if (entry.status !== "available") {
    assert.equal(entry.parameters, null);
    assert.equal(entry.source, null);
    assert.equal(entry.mappingEvidence.reason, "source-404");
    assert.equal(datamineWeaponSnapshot(entry), null);
    continue;
  }
  validateSource(entry.source, entry.path);
  assert.equal(entry.mappingEvidence.method, "exact-weapon-id-and-full-variant-name");
  assert.equal(entry.mappingEvidence.bulletName, entry.id);
  assert.deepEqual(Object.keys(entry.parameters).sort(), parameterKeys);
  for (const field of booleanFields)
    assert(entry.parameters[field] === null || typeof entry.parameters[field] === "boolean");
  for (const field of numberFields)
    assert(
      entry.parameters[field] === null ||
        (typeof entry.parameters[field] === "number" &&
          Number.isFinite(entry.parameters[field]) &&
          entry.parameters[field] >= 0),
    );
  assert(
    entry.parameters.guidanceType === null || typeof entry.parameters.guidanceType === "string",
  );
  assert([null, "radar", "optical"].includes(entry.parameters.seekerKind));
  if (verifySourceCache) {
    const { data, source } = await fetchDatamineJSON(entry.path, {
      commit: catalog.commit,
      parserVersion: catalog.parserVersion,
      offline: true,
      cacheDir: values["source-cache-dir"],
    });
    assert.deepEqual(entry.source, source);
    assert.equal(data.rocket.bulletName, entry.id);
    assert.deepEqual(entry.parameters, parseWeaponParameters(data));
  }
  assert.deepEqual(datamineWeaponSnapshot(entry).parameters, entry.parameters);
  assert.equal(datamineWeaponSnapshot({ ...entry, weaponId: "wrong" }), null);
  assert.equal(datamineWeaponSnapshot({ ...entry, name: `${entry.name} other variant` }), null);
  assert.deepEqual(
    datamineWeaponSnapshot({ ...entry, name: `2 × ${entry.name}` }).parameters,
    entry.parameters,
  );
}
assert.deepEqual(
  parseWeaponParameters({
    rocket: {
      guidanceType: "radar",
      timeFire: 3.2,
      timeFire1: 4.8,
      guidance: {
        radarSeeker: { active: true },
        inertialGuidance: { datalink: true },
        inertialNavigation: true,
        lockAfterLaunch: true,
        lockDistance: 25000,
      },
    },
  }),
  {
    guidanceType: "radar",
    seekerKind: "radar",
    radarActive: true,
    datalink: true,
    inertialNavigation: true,
    lockAfterLaunch: true,
    motorDurationSeconds: 3.2,
    sustainDurationSeconds: 4.8,
    lockDistanceMetres: 25000,
  },
);
assert.deepEqual(
  parseWeaponParameters({
    rocket: { guidanceType: "optical", guidance: { opticalSeeker: { rangeMax: 100000 } } },
  }),
  { ...parameterShape, guidanceType: "optical", seekerKind: "optical" },
);
assert.equal(
  parseWeaponParameters({
    rocket: { guidance: { radarSeeker: { active: "false" }, lockDistance: -1 } },
  }).radarActive,
  null,
);
for (const invalid of [-1, "0", NaN, Infinity])
  assert.equal(parseWeaponParameters({ rocket: { timeFire: invalid } }).motorDurationSeconds, null);
assert.equal(parseWeaponGameVersion(Buffer.from("2.61.0.58\n"), "2.61.0.58"), "2.61.0.58");
assert.throws(
  () => parseWeaponGameVersion(Buffer.from("2.61.0.58"), "9.9.9.9"),
  /version mismatch/,
);
assert.throws(
  () => parseWeaponGameVersion(Buffer.from("version unknown")),
  /Invalid Datamine version/,
);
assert.equal(
  parseWeaponParameters({ rocket: { guidance: { radarSeeker: {} } } }).radarActive,
  null,
);
assert.equal(
  parseWeaponParameters({ rocket: { guidance: { radarSeeker: { active: false } } } }).radarActive,
  false,
);
assert.equal(parseWeaponParameters({ rocket: { timeFire: 0 } }).motorDurationSeconds, 0);
assert.equal(parseWeaponParameters({}).motorDurationSeconds, null);
const explicitFalse = parseWeaponParameters({
  rocket: { guidance: { lockAfterLaunch: false, inertialGuidance: { datalink: false } } },
});
assert.equal(explicitFalse.datalink, false);
assert.equal(explicitFalse.lockAfterLaunch, false);
assert.equal(
  datamineWeaponRows({ parameters: explicitFalse }).find((row) => row.id === "datamine-datalink")
    .value,
  "否",
);
const a = catalog.weapons.find((entry) => entry.id === "us_aim_120a");
const d = catalog.weapons.find((entry) => entry.id === "us_aim_120d");
assert.notEqual(datamineWeaponSnapshot(a).id, datamineWeaponSnapshot(d).id);
assert.equal(datamineWeaponSnapshot({ weaponId: "r_77", name: "R-77M air-to-air missiles" }), null);
assert.equal(
  datamineWeaponSnapshot({ weaponId: a.weaponId, name: `160 × Countermeasures (BOL)${a.name}` }),
  null,
);
const option = { ...a, parameters: [{ id: "launch-range", label: "发射距离", value: "80 km" }] };
const snapshot = comparedMissile(option, {
  source: "https://wiki.warthunder.com/",
  checkedAt: "2026-12-01",
});
const original = structuredClone(snapshot);
option.parameters[0].value = "changed";
assert.deepEqual(snapshot, original);
snapshot.datamine.parameters.motorDurationSeconds = -1;
assert.notEqual(datamineWeaponSnapshot(a).parameters.motorDurationSeconds, -1);
assert.equal(
  selectComparedMissile(
    [snapshot],
    comparedMissile({ ...option, name: `2 × ${a.name}` }, { source: "wiki", checkedAt: "date" }),
    true,
  ).length,
  1,
);
let selected = [];
for (const entry of catalog.weapons.slice(0, 7))
  selected = selectComparedMissile(
    selected,
    comparedMissile({ ...entry, parameters: [] }, { source: "wiki", checkedAt: "date" }),
    true,
  );
assert.equal(selected.length, 6);
console.log(
  `Datamine weapons verified: ${ids.size} exact variants, ${paths.size} source paths (${ids.size} weapon files + version), ${parameterKeys.length} parsed parameters; structure, mapping, parser fixtures, missing/false/zero, snapshot isolation, dedup and six-model limit. Source cache reparse: ${verifySourceCache ? "verified" : "not requested (self-contained check)"}.`,
);
