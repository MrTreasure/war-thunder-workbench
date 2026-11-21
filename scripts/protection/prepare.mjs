import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { resolveDamageTypeValue } from "../../previews/protection-result/armor.mjs";
import { compileCollision } from "../../previews/protection-result/geometry.mjs";
import { buildTungstenPenetrationTable } from "../../previews/protection-result/ballistics.mjs";
import { selectTracePattern } from "../../previews/protection-result/trace-pattern.mjs";
import {
  compileSlopePreset,
  compileRicochetPreset,
} from "../../previews/protection-result/slope.mjs";
import {
  resolveMaterial,
  materialForDamageType,
} from "../../previews/protection-result/materials.mjs";
const directory = process.argv[2];
if (!directory) throw Error("Usage: node scripts/protection/prepare.mjs <private directory>");
const read = async (name) => JSON.parse(await readFile(join(directory, name), "utf8"));
const profile = JSON.parse(
  await readFile(process.argv[4] ?? new URL("../../data/protection-analysis-profile.json", import.meta.url), "utf8"),
);
const [collision, unit, weapon, audit] = await Promise.all(
  ["leopard-collision.json", "leopard-unit.json", "weapon.json", "audit.json"].map(read),
);
const damageModel = await read("damage-model.json");
const slopePresets = await read("slope-effects.json");
const classes = await read("armor-classes.json"),
  damageTypes = await read("damage-types.json");
for (const [name, expected] of Object.entries(audit.sources)) {
  const bytes = await readFile(join(directory, name));
  if (
    bytes.length !== expected.bytes ||
    createHash("sha256").update(bytes).digest("hex") !== expected.sha256
  )
    throw Error(`Stale audit: ${name}`);
}
const hidden = new Set([...(unit.commonWeapons?.hideNodes?.node ?? []), ...
  (profile.disabledModifications ?? []).flatMap(
    (name) => unit.modifications[name]?.disableModEffects?.hideNodes?.node ?? [],
  ),
]);
for (const node of collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ""));
compileCollision(collision.nodes);
const collisionByName = new Map(collision.nodes.map((node) => [node.name, node]));
const fields = [
  "armorThickness",
  "armorClass",
  "genericArmorQuality",
  "cumulativeArmorQuality",
  "armorEffectiveThicknessMax",
  "genericEffectiveThicknessMax",
  "ignoreSolidDimension",
];
const parts = {};
const unresolvedParts = [];
for (const node of audit.nodes) {
  if (node.mapping !== "unique") continue;
  const path = node.definitions[0].path;
  let value = unit;
  const properties = {},
    propertyPaths = {},
    chain = [];
  for (let i = 0; i < path.length; i++) {
    value = value[path[i]];
    chain.push({ properties: value, path: path.slice(0, i + 1).join("/") });
    for (const field of fields)
      if (Object.hasOwn(value, field)) {
        properties[field] = value[field];
        propertyPaths[field] = path.slice(0, i + 1).join("/") + "/" + field;
      }
  }
  const duplicateScalars = chain.flatMap(entry => Object.entries(entry.properties)
    .filter(([key, value]) => Array.isArray(value) && /^(?:hp|armorThickness|armorThrough|.*ArmorQuality|armorQuality|.*DamageMult|.*EffectiveThicknessMax)$/.test(key))
    .map(([key]) => `${entry.path}/${key}`));
  if (profile.allowUnresolvedParts && duplicateScalars.length) {
    unresolvedParts.push({ name: node.name, reason: "duplicate-scalar-properties", paths: duplicateScalars });
    continue;
  }
  const material = resolveMaterial(chain, classes);
  const sourceCollision = collisionByName.get(node.name);
  parts[node.name] = {
    group: path[1],
    label: profile.partLabels?.[node.name] ?? profile.groupLabels[path[1]] ?? "部件",
    internal: profile.internalGroups.includes(path[1]),
    baseHp:
      [...chain].reverse().find((entry) => Number.isFinite(entry.properties.hp))?.properties.hp ??
      null,
    properties,
    propertyPaths,
    material,
    damageResponse: {
      createSecondaryShatters: material.properties.createSecondaryShatters,
      fragmentGateSource: material.sources.createSecondaryShatters,
      kineticMultiplier: resolveDamageTypeValue(material.properties, damageTypes, damageModel.defaultKineticDamageProps.damageType, "DamageMult", 1).value,
      secondaryShatterMultiplier: resolveDamageTypeValue(material.properties, damageTypes, damageModel.defaultSecondaryShatterDamageProps.damageType, "DamageMult", 1).value,
      restrainDamage: material.properties.restrainDamage,
      ricochetDamage: material.properties.ricochetDamage,
      finalHpLossVerified: false,
    },
    contactMode: sourceCollision.behavior & 4 ? "solid" : "plate",
    contactModeBasis: "collision-SOLID-flag",
    kinetic: materialForDamageType(
      material,
      damageTypes,
      damageModel.defaultKineticDamageProps.damageType,
    ),
    cumulative: materialForDamageType(material, damageTypes, "cumulative"),
  };
}
const shells = Object.entries(weapon)
  .filter(([, value]) => value?.bullet?.bulletName)
  .map(([preset, { bullet }]) => ({
    id: bullet.bulletName,
    preset,
    type: bullet.bulletType,
    maxDistance: bullet.maxDistance,
    muzzleSpeed: bullet.speed,
    mass: bullet.mass,
    penetrationTable: Object.values(bullet.armorpower ?? {})
      .map(([penetration, distance]) => [distance, penetration])
      .sort((a, b) => a[0] - b[0]),
    slopeTable: bullet.ballistics?.slopeEffect ?? null,
    slopePreset: bullet.slopeEffectPreset ?? null,
    ricochetPreset: bullet.ricochetPreset ?? null,
    cumulativePenetration: bullet.cumulativeDamage?.armorPower ?? null,
    kineticFormula: bullet.damage?.kinetic ?? null,
    ballisticModel: bullet.ballisticsModel ?? (bullet.dynamicKv ? "DYNAMIC_KV" : "DEFAULT"),
    ballisticCaliber: bullet.ballisticCaliber ?? bullet.caliber,
    damageCaliber: bullet.damageCaliber ?? bullet.caliber,
    tracePattern: bullet.tracePattern ?? null,
    Cx: bullet.Cx,
    fragmentPreview: damageModel.secondaryShatters[bullet.secondaryShattersPreset]
      ? {
          preset: bullet.secondaryShattersPreset,
          basis: "source-preset-geometric-illustration",
          sourcePath: `damageModel/secondaryShatters/${bullet.secondaryShattersPreset}`,
          sections: Object.entries(damageModel.secondaryShatters[bullet.secondaryShattersPreset])
            .filter(([key, value]) => key.startsWith("section") && Number.isInteger(value.shatter?.count))
            .map(([, value]) => value),
          nativeDamageVerified: false,
        }
      : null,
  }));
if (new Set(shells.map((shell) => shell.id)).size !== shells.length)
  throw Error("Duplicate selectable ammunition identity");
const attackerUnit = process.argv[5] ? JSON.parse(await readFile(process.argv[5], "utf8")) : unit;
for (const shell of shells)
  if (!Object.hasOwn(attackerUnit.modifications, shell.preset))
    throw Error(`Ammunition preset is not registered on this vehicle: ${shell.preset}`);
// HEAT body penetration is not its shaped-charge jet penetration.
for (const shell of shells) if (shell.type.startsWith("heat")) shell.penetrationTable = [];
for (const shell of shells) {
  shell.compiledTracePattern = selectTracePattern(
    shell.damageCaliber,
    shell.tracePattern,
    Object.values(damageModel.traceStrategy),
  );
  const ricochet = damageModel.ricochetPresets[shell.ricochetPreset];
  shell.compiledRicochet = ricochet ? compileRicochetPreset(ricochet) : null;
  const sourceSlope = shell.slopeTable?.table ?? slopePresets[shell.slopePreset];
  shell.compiledSlope = sourceSlope ? compileSlopePreset(sourceSlope) : null;
  shell.slopeBasis = shell.slopeTable?.table
    ? "projectile-override"
    : sourceSlope
      ? "named-preset"
      : "unknown";
  shell.penetrationBasis = shell.penetrationTable.length ? "source-table" : "unknown";
  if (
    shell.penetrationTable.length ||
    shell.kineticFormula?.lanzOdermattMaterial !== "tungsten" ||
    shell.ballisticModel !== "DEFAULT"
  )
    continue;
  shell.penetrationTable = buildTungstenPenetrationTable(
    {
      ...shell,
      workingLengthMm: shell.kineticFormula.lanzOdermattWorkingLength,
      densityKgM3: shell.kineticFormula.lanzOdermattDensity,
      damageCaliberMm: Math.fround(shell.damageCaliber * 1000),
    },
    damageModel.penetrationDistances.dist,
  );
  shell.penetrationBasis = "native-tungsten-default-ballistics";
}
const payload = {
  schema: 1,
  vehicleId: profile.vehicleId,
  display: profile.display,
  rendering: profile.rendering,
  sourceStatus: "local-snapshot-version-unverified",
  collision,
  parts,
  unresolvedParts,
  shells,
  provenance: {
    kind: "local-game-snapshot",
    sources: audit.sources,
    clientBuildUsedForArithmetic: profile.clientBuildUsedForArithmetic,
    fullClientParityVerified: false,
  },
  rules: {
    maxArmorEffectiveScale: damageModel.maxArmorEffectiveScale,
    minCaliberForSlopeEffect: damageModel.minCaliberForSlopeEffect,
    armorBreachK: damageModel.armorBreachK,
    usedArmorOverlap: damageModel.usedArmorOverlap,
    minArmorOverlap: damageModel.minArmorOverlap,
    maxArmorOverlap: damageModel.maxArmorOverlap,
  },
};
await writeFile(
  process.argv[3] ?? join(directory, "browser-data.json"),
  JSON.stringify(payload) + "\n",
);
console.log(
  `${collision.nodes.length} nodes; ${Object.keys(parts).length} mapped parts; ${shells.length} rounds`,
);
