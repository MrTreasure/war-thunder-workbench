import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";

const root = resolve(import.meta.dirname, "../..");
const directory = resolve(process.argv[2] || "artifacts/private-native-browser");
const cli = process.env.WT_UNPACK || "wt-unpack";
const registry = JSON.parse(await readFile(join(root, "data/protection-native-vehicles.json")));
const source = JSON.parse(await readFile(join(directory, "cdn-files.json")));
const template = JSON.parse(await readFile(join(root, "data/protection-analysis-profile.json")));
const details = JSON.parse(await readFile(join(root, "data/vehicle-details.json")));
const decode = await createNativeDecoder(await readFile(join(directory, "decoder.wasm")));
const descriptor = await readFile(join(directory, "cdn-content_base_res_dynModelDesc.bin"));
const files = {
  "damage-model.json": "config/damagemodel.blk",
  "armor-classes.json": "gamedata/damage_model/armor_classes.blk",
  "damage-types.json": "gamedata/damage_model/damage_types.blk",
  "slope-effects.json": "gamedata/damage_model/slope_effect.blk",
  "weapon.json": "gamedata/weapons/groundmodels_weapons/120mm_rheinmetall_l44_user_cannon.blk",
  "attacker-unit.json": "gamedata/units/tankmodels/germ_leopard_2a4.blk",
};
function extract(path) {
  const result = spawnSync(cli, ["cat", "--blk", "json", `${join(directory, "aces.vromfs.bin")}:${path}`], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) throw Error(result.stderr);
  return JSON.parse(result.stdout);
}
for (const [file, path] of Object.entries(files)) await writeFile(join(directory, file), JSON.stringify(extract(path)));
const payload = {};
for (const vehicle of registry.vehicles) {
  const dir = join(directory, vehicle.id);
  await mkdir(dir, { recursive: true });
  for (const file of Object.keys(files)) await copyFile(join(directory, file), join(dir, file));
  const unit = extract(`gamedata/units/tankmodels/${vehicle.id}.blk`);
  if (unit.model !== vehicle.model) throw Error(`Model identity mismatch: ${vehicle.id}`);
  const pack = await readFile(join(directory, `cdn-content_base_res_tanks_${vehicle.id}.grp`));
  const collision = decode(4, pack, { model: vehicle.model }).metadata;
  const xrayName = vehicle.model + "_xray";
  const material = decode(0, descriptor, { model: xrayName }).metadata;
  const xray = decode(1, pack, { model: xrayName, lod: 0, rigidMaterials: material.rigidMaterials, materialCount: material.materials.length }).metadata;
  const hidden = [...(unit.commonWeapons?.hideNodes?.node ?? []), ...(unit.modifications?.tank_bulldozer_blade?.disableModEffects?.hideNodes?.node ?? [])];
  const names = new Set(collision.nodes.map(n => n.name));
  const xrayParts = Object.fromEntries([...new Set(xray.meshes.map(m => m.node))].map(name => [name, names.has(name.replace(/_xray$/, "_dm")) ? name.replace(/_xray$/, "_dm") : null]));
  const profile = { ...template, vehicleId: vehicle.id, model: vehicle.model,
    display: { name: vehicle.name, configuration: "未安装推土铲 · 炮塔朝前", wikiUrl: `https://wiki.warthunder.com/unit/${vehicle.id}` },
    groupLabels: { ...template.groupLabels, turret_front_composite_armor: "炮塔复合装甲", ex_armor_era_hull_turret: "反应装甲支架", era_hull_front: "车体前部反应装甲", era_hull_side: "车体侧面反应装甲", era_turret_front: "炮塔前部反应装甲", era_turret_top: "炮塔顶部反应装甲", body_side_screens: "侧裙" },
    rendering: { exteriorLod: 1, xrayModel: xrayName, xrayParts, hiddenNodes: hidden, xrayFallbackParts: [] } };
  await writeFile(join(dir, "leopard-unit.json"), JSON.stringify(unit));
  await writeFile(join(dir, "leopard-collision.json"), JSON.stringify(collision));
  await writeFile(join(dir, "profile.json"), JSON.stringify(profile));
  for (const [script, args] of [["audit.mjs", [dir, vehicle.model]], ["prepare.mjs", [dir, join(dir, "browser-data.json"), join(dir, "profile.json"), join(dir, "attacker-unit.json")]]]) {
    const result = spawnSync(process.execPath, [join(root, "scripts/protection", script), ...args], { encoding: "utf8" });
    if (result.status !== 0) throw Error(result.stderr);
  }
  const data = JSON.parse(await readFile(join(dir, "browser-data.json")));
  const mapped = new Set(Object.values(xrayParts).filter(Boolean));
  data.rendering.xrayFallbackParts = Object.entries(data.parts).filter(([id, part]) => part.internal && !mapped.has(id)).map(([id]) => id);
  data.sourceStatus = "official-cdn-snapshot";
  data.provenance.kind = "official-cdn-snapshot";
  data.provenance.assetVersion = source.version;
  data.provenance.manifestSha256 = source.manifestSha256;
  data.provenance.configArchiveSha1 = source.files.find(f => f.path === "aces.vromfs.bin").sha1;
  const performance = details.vehicles[vehicle.id]?.performance;
  const units = { "km/h": "千米/时", "hp/t": "马力/吨", hp: "马力", t: "吨", s: "秒", "°/s": "度/秒" };
  data.stats = { vehicleId: vehicle.id, mode: "陆战历史 · 完全体 · 基础乘员", checkedAt: performance?.checkedAt ?? null,
    metrics: (performance?.metrics ?? []).filter(m => ["max-speed-forward", "max-speed-backward", "power-to-weight", "engine-power", "weight", "reload", "turret-rotation-horizontal"].includes(m.id)).map(m => ({ id: m.id, label: m.label, unit: units[m.unit] ?? m.unit, value: m.modes?.rb?.spaded ?? null })), armor: performance?.groundCombat?.armor ?? [] };
  // Geometry is reconstructed by WASM in the browser, never supplied as preconverted JSON.
  delete data.collision;
  payload[vehicle.id] = data;
  console.log(`${vehicle.name}: ${collision.nodes.length} collision nodes, ${Object.keys(data.parts).length} mapped, ${Object.values(data.parts).filter(p => p.group === "crew").length} crew`);
}
await writeFile(join(directory, "normalized-targets.json"), JSON.stringify(payload));
