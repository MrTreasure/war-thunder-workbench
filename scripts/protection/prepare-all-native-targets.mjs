import { readFile, writeFile, mkdir, copyFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";
import { createProtectionEngine } from "../../previews/protection-result/engine/index.mjs";

const root = resolve(import.meta.dirname, "../..");
const directory = resolve(process.argv[2] || "artifacts/private-native-browser");
const client = process.env.WT_NATIVE_CLIENT;
if (!client) throw Error("WT_NATIVE_CLIENT is required");
const cli = process.env.WT_UNPACK || "wt-unpack";
const read = async path => JSON.parse(await readFile(path, "utf8"));
const catalog = await read(join(root, "data/protection-hd-resource-catalog.json"));
const officialManifest = await read(join(directory, "cdn-files.json"));
const unitArchiveRecord = officialManifest.files.find(file => file.path === "aces.vromfs.bin");
const unitArchiveBytes = await readFile(join(directory, "aces.vromfs.bin"));
if (unitArchiveBytes.length !== unitArchiveRecord.size || createHash("sha1").update(unitArchiveBytes).digest("hex") !== unitArchiveRecord.sha1)
  throw Error("Unit archive does not match the pinned official manifest");
const inventory = await read(join(root, "artifacts/private-protection-capacity/inventory.json"));
const vehicles = new Map(inventory.vehicles.map(v => [v.id, v]));
const template = await read(join(root, "data/protection-analysis-profile.json"));
const details = await read(join(root, "data/vehicle-details.json"));
const wasm = await readFile(join(directory, "decoder.wasm"));
let decode = await createNativeDecoder(wasm);
const output = join(root, "data/generated/protection-targets");
await mkdir(output, { recursive: true });
const scratch = join(directory, "normalize-current");
await mkdir(scratch, { recursive: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
function extract(path) {
  const result = spawnSync(cli, ["cat", "--blk", "json", `${join(directory, "aces.vromfs.bin")}:${path}`], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) throw Error(result.stderr || "Unit extraction failed");
  return JSON.parse(result.stdout);
}
for (const [file, path] of Object.entries({
  "damage-model.json": "config/damagemodel.blk", "armor-classes.json": "gamedata/damage_model/armor_classes.blk",
  "damage-types.json": "gamedata/damage_model/damage_types.blk", "slope-effects.json": "gamedata/damage_model/slope_effect.blk",
  "weapon.json": "gamedata/weapons/groundmodels_weapons/120mm_rheinmetall_l44_user_cannon.blk",
  "attacker-unit.json": "gamedata/units/tankmodels/germ_leopard_2a4.blk",
})) await writeFile(join(scratch, file), JSON.stringify(extract(path)));
const resources = Object.fromEntries(Object.values(catalog.resources).map(r => [r.name, {
  path: r.sources[0].packPath, offset: r.sources[0].offset, size: r.bytes, sha256: r.sha256,
  fullSize: catalog.packs[r.sources[0].packPath].bytes,
  label: r.kind === "grp" ? "原始载具模型" : r.kind === "texture" ? "高清贴图" : "原始材质资源",
  contents: r.kind === "grp" ? "外观、内构与碰撞几何" : "经完整性校验的原始资源", url: r.url,
}]));
const retryIds = process.env.WT_PROTECTION_TARGET_IDS?.split(",").filter(Boolean);
const previousRegistry = retryIds ? await read(join(root, "data/protection-native-registry.json")) : null;
const previousReport = retryIds ? await read(join(directory, "all-model-check.json")) : null;
const targets = previousRegistry?.targets ?? {}, records = previousReport?.records.filter(r => !retryIds.includes(r.id)) ?? [], failures = previousReport?.failures.filter(r => !retryIds.includes(r.id)) ?? [];
const array = value => Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
async function original(resource) {
  const item = catalog.resources[resource];
  const bytes = await readFile(join(client, item.sources[0].packPath));
  if (bytes.length !== item.bytes || sha(bytes) !== item.sha256) throw Error("Source pack changed");
  return bytes;
}
for (const [index, vehicle] of catalog.vehicles.entries()) {
  if (retryIds && !retryIds.includes(vehicle.id)) continue;
  try {
    if (index % 20 === 0) decode = await createNativeDecoder(wasm);
    const info = vehicles.get(vehicle.id);
    const unit = extract(`gamedata/units/tankmodels/${vehicle.id}.blk`);
    if (unit.model !== vehicle.model) throw Error(`Unit/model mismatch: ${unit.model}`);
    const descriptorItem = vehicle.descriptors.find(d => d.model === vehicle.model);
    const descriptor = await original(descriptorItem.resource);
    const exteriorPack = await original(vehicle.geometry.exterior[0].resource);
    const collisionPack = vehicle.geometry.collision[0].resource === vehicle.geometry.exterior[0].resource ? exteriorPack : await original(vehicle.geometry.collision[0].resource);
    const interiorPack = vehicle.geometry.interior[0].resource === vehicle.geometry.exterior[0].resource ? exteriorPack : await original(vehicle.geometry.interior[0].resource);
    const material = decode(0, descriptor, { model: vehicle.model }).metadata;
    const exterior = decode(1, exteriorPack, { model: vehicle.model, lod: 0, rigidMaterials: material.rigidMaterials, materialCount: material.materials.length }).metadata;
    const collision = decode(4, collisionPack, { model: vehicle.model }).metadata;
    const xrayName = vehicle.model + "_xray";
    const xrayMaterial = decode(0, descriptor, { model: xrayName }).metadata;
    const xray = decode(1, interiorPack, { model: xrayName, lod: 0, rigidMaterials: xrayMaterial.rigidMaterials, materialCount: xrayMaterial.materials.length }).metadata;
    const names = new Set(collision.nodes.map(n => n.name));
    const xrayParts = Object.fromEntries([...new Set(xray.meshes.map(m => m.node))].map(name => [name, names.has(name.replace(/_xray$/, "_dm")) ? name.replace(/_xray$/, "_dm") : null]));
    const hidden = [...array(unit.commonWeapons?.hideNodes?.node), ...array(unit.modifications?.tank_bulldozer_blade?.disableModEffects?.hideNodes?.node)];
    const profile = { ...template, allowUnresolvedParts: true, vehicleId: vehicle.id, model: vehicle.model,
      display: { name: info.name, configuration: "原始载具配置 · 炮塔朝前", wikiUrl: `https://wiki.warthunder.com/unit/${vehicle.id}` },
      rendering: { exteriorLod: 0, xrayModel: xrayName, xrayParts, hiddenNodes: hidden, xrayFallbackParts: [] } };
    await writeFile(join(scratch, "leopard-unit.json"), JSON.stringify(unit));
    await writeFile(join(scratch, "leopard-collision.json"), JSON.stringify(collision));
    await writeFile(join(scratch, "profile.json"), JSON.stringify(profile));
    for (const [script, args] of [["audit.mjs", [scratch, vehicle.model]], ["prepare.mjs", [scratch, join(scratch, "browser-data.json"), join(scratch, "profile.json"), join(scratch, "attacker-unit.json")]]]) {
      const result = spawnSync(process.execPath, [join(root, "scripts/protection", script), ...args], { encoding: "utf8", maxBuffer: 1024 * 1024 });
      if (result.status !== 0) throw Error(result.stderr || "Dataset preparation failed");
    }
    const data = await read(join(scratch, "browser-data.json"));
    const mapped = new Set(Object.values(xrayParts).filter(Boolean));
    data.rendering.xrayFallbackParts = Object.entries(data.parts).filter(([id, part]) => part.internal && !mapped.has(id)).map(([id]) => id);
    data.sourceStatus = "official-cdn-snapshot";
    data.provenance.kind = "official-cdn-snapshot";
    data.provenance.assetVersion = "2.61.0.33";
    data.provenance.configArchiveSha1 = unitArchiveRecord.sha1;
    data.provenance.manifestSha256 = officialManifest.manifestSha256;
    data.provenance.fullClientParityVerified = false;
    const performance = details.vehicles[vehicle.id]?.performance;
    const units = { "km/h": "千米/时", "hp/t": "马力/吨", hp: "马力", t: "吨", s: "秒", "°/s": "度/秒" };
    data.stats = { vehicleId: vehicle.id, mode: "陆战历史 · 完全体 · 基础乘员", checkedAt: performance?.checkedAt ?? null,
      metrics: (performance?.metrics ?? []).filter(m => ["max-speed-forward", "max-speed-backward", "power-to-weight", "engine-power", "weight", "reload", "turret-rotation-horizontal"].includes(m.id)).map(m => ({ id: m.id, label: m.label, unit: units[m.unit] ?? m.unit, value: m.modes?.rb?.spaded ?? null })), armor: performance?.groundCombat?.armor ?? [] };
    createProtectionEngine(data);
    delete data.collision;
    const bytes = Buffer.from(JSON.stringify(data));
    await writeFile(join(output, vehicle.id + ".json"), bytes);
    await copyFile(join(scratch, "audit.json"), join(output, vehicle.id + ".audit.json"));
    const textures = Object.fromEntries(descriptorItem.textures.map(name => {
      const texture = catalog.textures[name];
      if (!texture) throw Error(`Missing texture ${name}`);
      return [name, { [texture.quality === "hq" ? "hq" : "base"]: { key: catalog.resources[texture.resource].name, header: [...Buffer.from(texture.header32Hex, "hex")] } }];
    }));
    targets[vehicle.id] = { id: vehicle.id, model: vehicle.model, name: info.name, country: info.country,
      pack: catalog.resources[vehicle.geometry.exterior[0].resource].name,
      collisionPack: catalog.resources[vehicle.geometry.collision[0].resource].name,
      interiorPack: catalog.resources[vehicle.geometry.interior[0].resource].name,
      descriptor: catalog.resources[descriptorItem.resource].name, textures, textureNames: descriptorItem.textures,
      dataSha256: sha(bytes), dataBytes: bytes.length };
    records.push({ id: vehicle.id, model: vehicle.model, meshes: exterior.meshes.length, collisionNodes: collision.nodes.length, mappedParts: Object.keys(data.parts).length, dataSha256: sha(bytes) });
    console.log(`${index + 1}/${catalog.vehicles.length} ${vehicle.id} ready`);
  } catch (error) {
    failures.push({ id: vehicle.id, model: vehicle.model, error: error.message });
    console.log(`${index + 1}/${catalog.vehicles.length} ${vehicle.id} FAILED: ${error.message.split("\n")[0]}`);
  }
}
await writeFile(join(directory, "all-model-check.json"), JSON.stringify({ runtime: "Node WASM and engine dataset validation; not native shot parity", records, failures }, null, 2));
if (!targets.ussr_t_80ud) throw Error("Default target did not pass validation");
await writeFile(join(root, "data/protection-native-registry.json"), JSON.stringify({ schema: 1, version: "2.61.0.33", quality: "hq-only", defaultVehicleId: "ussr_t_80ud", resources, targets }) + "\n");
await writeFile(join(output, "manifest.json"), JSON.stringify({ schema: 1, vehicles: records.map(r => ({ id: r.id, sha256: r.dataSha256 })), failures }));
const reconstructionPath = join(root, "data/protection-reconstruction.json");
const reconstruction = await read(reconstructionPath);
reconstruction.vehicleIds = [...new Set([reconstruction.vehicleId, ...Object.keys(targets)])];
await writeFile(reconstructionPath, JSON.stringify(reconstruction, null, 2) + "\n");
await rm(scratch, { recursive: true, force: true });
console.log(JSON.stringify({ ready: records.length, failed: failures.length }));
