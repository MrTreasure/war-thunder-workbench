/** Read explicit client configuration for officially announced additions. */
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readGitSource, fullSha } from "./datamine-git-source.mjs";
const { values } = parseArgs({
  options: {
    commit: { type: "string" },
    candidates: { type: "boolean" },
    repository: { type: "string", default: "/vol1/1000/appdata/war-thunder-datamine/repository" },
  },
});
const commit = fullSha(values.commit);
const read = (path) => readGitSource({ repositoryPath: values.repository, commit, path });
const version = (await read("version")).body.toString().trim();
const registry = JSON.parse(await readFile("data/datamine-vehicle-preview.json", "utf8"));
const release = values.candidates
  ? {
      vehicles: registry.vehicles
        .filter((row) => !row.removedFromGame)
        .map((row) => ({ id: row.unit.id })),
    }
  : JSON.parse(await readFile("data/vehicle-release-confirmations.json", "utf8"));
const costFile = await read("char.vromfs.bin_u/config/wpcost.blkx");
const costs = JSON.parse(costFile.body);
if (registry.commit !== commit) throw Error("Refresh registry to the same source commit first");
let fields = 0;
for (const confirmed of release.vehicles) {
  const entry = registry.vehicles.find((row) => row.unit.id === confirmed.id);
  if (!entry) throw Error(`Missing announced vehicle ${confirmed.id}`);
  const sources = [],
    parameters = [];
  const source = async (path) => {
    const result = await read(path);
    sources.push(result.provenance);
    return { data: JSON.parse(result.body), index: sources.length - 1 };
  };
  const add = (record, pointer, label, unit = "") => {
    const value = pointer.split("/").reduce((value, key) => value?.[key], record.data);
    if (
      (typeof value === "number" && Number.isFinite(value) && value >= 0) ||
      typeof value === "boolean"
    )
      parameters.push({ label, value, unit, pointer: "/" + pointer, sourceIndex: record.index });
  };
  const prefix = "aces.vromfs.bin_u/gamedata/";
  const aircraft = ["aviation", "helicopters"].includes(entry.category);
  const path =
    prefix +
    (aircraft
      ? "flightmodels/"
      : entry.category === "ground"
        ? "units/tankmodels/"
        : "units/ships/") +
    entry.unit.id +
    ".blkx";
  let model;
  try {
    model = await source(path);
  } catch (error) {
    if (values.candidates && error.code === "SOURCE_ABSENT") continue;
    throw error;
  }
  if (aircraft) {
    for (const [key, label] of [
      ["haveCCIPForRocket", "火箭弹连续计算命中点"],
      ["haveCCIPForBombs", "炸弹连续计算命中点"],
      ["haveCCRPForBombs", "炸弹连续计算投放点"],
      ["havePointOfInterestDesignator", "目标点指示"],
      ["hasHelmetDesignator", "头盔目标指示"],
      ["laserDesignator", "激光指示器"],
    ])
      add(model, key, label);
    if (typeof model.data.fmFile === "string") {
      const fm = await source(
        prefix + "flightmodels/" + model.data.fmFile.replace(/\.blk$/, ".blkx"),
      );
      for (const [key, label, unit] of [
        ["Mass/EmptyMass", "空机质量配置", "kg"],
        ["Mass/Takeoff", "起飞质量配置", "kg"],
        ["Mass/MaxFuelMass0", "内部燃油质量配置", "kg"],
        ["Mass/GearDestructionIndSpeed", "起落架破坏指示空速配置", "km/h"],
      ])
        add(fm, key, label, unit);
      // Passport tables are deliberately excluded: current new jets contain duplicated placeholder curves.
    }
  } else if (entry.category === "ground") {
    for (const [key, label, unit] of [
      ["VehiclePhys/Mass/Empty", "空车质量配置", "kg"],
      ["VehiclePhys/Mass/TakeOff", "总质量配置", "kg"],
      ["VehiclePhys/Mass/Fuel", "燃油质量配置", "kg"],
      ["VehiclePhys/engine/horsePowers", "发动机功率配置", "hp"],
      ["VehiclePhys/engine/maxRPM", "发动机最高转速", "rpm"],
      ["VehiclePhys/engine/minRPM", "发动机最低转速", "rpm"],
    ])
      add(model, key, label, unit);
  } else {
    for (const [key, label, unit] of [
      ["ShipPhys/mass/Empty", "空载质量配置", "kg"],
      ["ShipPhys/engines/horsePowers", "动力功率配置", "hp"],
      ["torpedoLaunchMaxDepth", "鱼雷发射最大深度配置", "m"],
      ["mineSetMaxDepth", "水雷布设最大深度配置", "m"],
      ["maxSubmarineControlDepth", "潜艇最大控制深度配置", "m"],
      ["haveActiveSonar", "主动声呐", ""],
      ["isSubmarine", "潜艇", ""],
    ])
      add(model, key, label, unit);
  }
  const cost = { data: costs[entry.unit.id], index: sources.push(costFile.provenance) - 1 };
  if (!parameters.length && values.candidates && !cost.data) continue;
  for (const [key, label, unit] of [
    ["crewTotalCount", "成员数量", "人"],
    ["minCrewMemberAliveCount", "最低存活成员配置", "人"],
    ["primaryWeaponAutoLoader", "主武器自动装填", ""],
    ["reloadTime_cannon", "主炮装填时间配置", "s"],
    ["maxFlightTimeMinutes", "最长飞行时间配置", "min"],
  ]) {
    const before = parameters.length;
    add(cost, key, label, unit);
    if (parameters.length > before)
      parameters.at(-1).pointer = "/" + entry.unit.id + parameters.at(-1).pointer;
  }
  if (!parameters.length && values.candidates) continue;
  if (!parameters.length) throw Error(`No verified parameters for ${confirmed.id}`);
  entry.unit.datamineParameters = {
    commit,
    version,
    checkedAt: new Date().toISOString(),
    sources,
    values: parameters,
  };
  fields += parameters.length;
}
await writeFile("data/datamine-vehicle-preview.json", JSON.stringify(registry, null, 2) + "\n");
console.log(JSON.stringify({ commit, version, vehicles: release.vehicles.length, fields }));
