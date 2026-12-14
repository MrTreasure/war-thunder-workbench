import { readFile, writeFile, rename } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import {
  fetchDatamineJSON,
  fetchDatamineSource,
  validateDatamineCommit,
} from "./datamine-source.mjs";

export function parseWeaponGameVersion(body, expected) {
  const version = body.toString("utf8").trim();
  if (!/^\d+\.\d+\.\d+\.\d+$/u.test(version)) throw new Error("Invalid Datamine version source.");
  if (expected !== undefined && expected !== version)
    throw new Error(`Datamine version mismatch: expected ${expected}, source ${version}`);
  return version;
}

export function parseWeaponParameters(data) {
  const rocket = data?.rocket || {};
  const guidance = rocket.guidance || {};
  const number = (value) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const boolean = (value) => (typeof value === "boolean" ? value : null);
  return {
    guidanceType: typeof rocket.guidanceType === "string" ? rocket.guidanceType : null,
    seekerKind:
      guidance.radarSeeker && typeof guidance.radarSeeker === "object"
        ? "radar"
        : guidance.opticalSeeker && typeof guidance.opticalSeeker === "object"
          ? "optical"
          : null,
    radarActive: boolean(guidance.radarSeeker?.active),
    datalink: boolean(guidance.inertialGuidance?.datalink),
    inertialNavigation: boolean(guidance.inertialNavigation),
    lockAfterLaunch: boolean(guidance.lockAfterLaunch),
    motorDurationSeconds: number(rocket.timeFire),
    sustainDurationSeconds: number(rocket.timeFire1),
    lockDistanceMetres: number(guidance.lockDistance),
  };
}

export const normalizeWeaponName = (name) =>
  name
    .normalize("NFKC")
    .replace(/^\s*\d+\s*×\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

export async function collectWeapons(options) {
  const commit = validateDatamineCommit(options.commit);
  const target = options.output || "data/datamine-weapons.json";
  const catalog = JSON.parse(await readFile("data/datamine-weapons.json", "utf8"));
  const version = await fetchDatamineSource("version", {
    ...options,
    commit,
    parserVersion: catalog.parserVersion,
  });
  const gameVersion = parseWeaponGameVersion(version.body, options.gameVersion);
  const local = JSON.parse(await readFile("data/vehicle-details.json", "utf8"));
  const weapons = [];
  for (const entry of catalog.weapons) {
    const matches = Object.entries(local.vehicles).flatMap(([vehicleId, vehicle]) =>
      (vehicle.loadouts?.compatibility || [])
        .filter(
          (option) =>
            option.weaponId === entry.weaponId && normalizeWeaponName(option.name) === entry.name,
        )
        .map((option) => ({
          vehicleId,
          weaponId: option.weaponId,
          name: option.name,
          source: option.source || null,
          checkedAt: vehicle.loadouts.checkedAt,
          sha256: vehicle.loadouts.htmlSha256,
        })),
    );
    if (!matches.length) throw new Error(`No exact local loadout identity: ${entry.name}`);
    let fetched;
    try {
      fetched = await fetchDatamineJSON(entry.path, {
        ...options,
        commit,
        parserVersion: catalog.parserVersion,
      });
    } catch (error) {
      if (error.status !== 404) throw error;
      weapons.push({
        ...entry,
        status: "unknown",
        source: null,
        mappingEvidence: {
          localOptions: [matches[0]],
          matchedVehicleIds: [...new Set(matches.map((match) => match.vehicleId))],
          reason: "source-404",
          attemptedSource: {
            repository: "gszabi99/War-Thunder-Datamine",
            commit,
            path: entry.path,
            url: `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${commit}/${entry.path}`,
            checkedAt: new Date().toISOString(),
            parserVersion: catalog.parserVersion,
            status: 404,
            sha256: null,
            bytes: null,
          },
        },
        parameters: null,
      });
      continue;
    }
    const { data, source } = fetched;
    if (
      !data.rocketGun ||
      data.rocket?.bulletName !== entry.id ||
      !entry.path.endsWith(`/${entry.id}.blkx`)
    )
      throw new Error(`Unverified rocket identity: ${entry.path}`);
    weapons.push({
      ...entry,
      status: "available",
      source,
      mappingEvidence: {
        method: "exact-weapon-id-and-full-variant-name",
        bulletName: data.rocket.bulletName,
        localOptions: [matches[0]],
        matchedVehicleIds: [...new Set(matches.map((match) => match.vehicleId))],
      },
      parameters: parseWeaponParameters(data),
    });
  }
  const result = {
    ...catalog,
    commit,
    gameVersion,
    versionSource: version.source,
    weapons,
  };
  await writeFile(`${target}.next`, JSON.stringify(result, null, 2) + "\n");
  await rename(`${target}.next`, target);
  console.log(
    `Datamine weapons: ${weapons.filter((entry) => entry.status === "available").length}/${weapons.length}, commit ${commit}`,
  );
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      help: { type: "boolean", short: "h" },
      commit: { type: "string" },
      "game-version": { type: "string" },
      "cache-dir": { type: "string" },
      proxy: { type: "string" },
      output: { type: "string" },
      offline: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: node scripts/collect-datamine-weapons.mjs --commit <full SHA> [--game-version <expected version>] [--cache-dir <private cache>] [--proxy <local HTTP proxy>] [--output <candidate JSON>] [--offline]\nGame version is read from the same commit's version file; --game-version asserts an expected value. --help does not read or fetch sources.",
    );
  } else
    await collectWeapons({
      commit: values.commit,
      gameVersion: values["game-version"],
      cacheDir: values["cache-dir"],
      proxy: values.proxy,
      output: values.output,
      offline: values.offline,
    });
}
