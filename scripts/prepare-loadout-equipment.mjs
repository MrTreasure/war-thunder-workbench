/** Supplement an exact saved catalog revision; never rename or migrate its options. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadoutRevision } from "../src/loadouts.ts";
const root = resolve(import.meta.dirname, "..");
const read = async (name) => JSON.parse(await readFile(resolve(root, "data", name), "utf8"));
const facts = await read("generated/datamine-equipment-facts.json");
const details = await read("vehicle-details.json");
const normalize = (name) =>
  name
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
const sources = {},
  entries = [],
  unresolved = [];
const kinds = {
  "optical-targeting-pod": "光学瞄准吊舱",
  "radar-pod": "雷达吊舱",
  "targeting-pod": "瞄准吊舱",
  equipment: "设备",
};
for (const [vehicleId, vehicle] of Object.entries(details.vehicles)) {
  const loadouts = vehicle.loadouts;
  if (!loadouts) continue;
  for (const option of loadouts.compatibility || []) {
    const matches = Object.values(facts.equipment).filter(
      (equipment) =>
        equipment.recordType === "equipment" &&
        equipment.names.en &&
        normalize(equipment.names.en) === normalize(option.name) &&
        equipment.vehicleBindings.some((binding) => binding.vehicleId === vehicleId),
    );
    if (!matches.length) continue;
    if (matches.length !== 1) {
      unresolved.push({ vehicleId, name: option.name, reason: "ambiguous-equipment-binding" });
      continue;
    }
    const equipment = matches[0];
    // Catalog masses can represent a rack or a stale variant. Do not attach
    // a similarly named pod to such a configuration without further evidence.
    if ((option.count ?? 1) !== 1 || option.weightKg !== equipment.massKg) {
      unresolved.push({ vehicleId, name: option.name, reason: "count-or-mass-differs" });
      continue;
    }
    const fields = [];
    const add = (id, label, value, parameter) => {
      const sourcePath = parameter?.sourcePath || equipment.sourcePath;
      sources[sourcePath] = facts.sources[sourcePath];
      fields.push({
        id: `dm-${id}`,
        label,
        value,
        sourcePath,
        sourceSha256: parameter?.sourceSha256 || equipment.sourceSha256,
        jsonPath: parameter?.jsonPath || '$["targetingPodGun"]',
      });
    };
    add("equipment-type", "设备类型", kinds[equipment.kind] || "设备");
    const binding = equipment.vehicleBindings.find((item) => item.vehicleId === vehicleId);
    const angles = binding.parameters.find((parameter) =>
      parameter.jsonPath.endsWith('["angularLimits"]'),
    );
    if (
      Array.isArray(angles?.value) &&
      angles.value.length === 4 &&
      angles.value.every(Number.isFinite)
    ) {
      add(
        "camera-horizontal",
        "相机水平转角",
        `${angles.value[0]}° ～ ${angles.value[1]}°`,
        angles,
      );
      add("camera-vertical", "相机垂直转角", `${angles.value[2]}° ～ ${angles.value[3]}°`, angles);
    }
    for (const parameter of binding.parameters) {
      if (
        /^\$\["nightVision"\]\["sightTPod(?:Thermal|Ir)"\]/u.test(parameter.jsonPath) &&
        parameter.jsonPath.endsWith('["resolution"]') &&
        Array.isArray(parameter.value) &&
        parameter.value.length === 2 &&
        parameter.value.every(Number.isFinite)
      ) {
        const thermal = parameter.jsonPath.includes("Thermal");
        const ir = parameter.jsonPath.includes("Ir");
        if (thermal || ir)
          add(
            `camera-resolution-${thermal ? "thermal" : "ir"}`,
            thermal ? "热成像分辨率" : "微光夜视分辨率",
            parameter.value.join(" × "),
            parameter,
          );
      }
    }
    for (const sensor of equipment.sensors.filter((sensor) =>
      binding.sensorPaths.includes(sensor.path),
    )) {
      if (!["optical-tracker", "radar"].includes(sensor.kind)) continue;
      if (sensor.parameters.some((parameter) => parameter.value === "radarIntercept")) continue;
      for (const parameter of sensor.parameters) {
        if (
          !["参考/配置距离", "最大配置距离"].includes(parameter.label) ||
          !Number.isFinite(parameter.value)
        )
          continue;
        const match = /^\$\["transivers"\]\["([^"\]]+)"\]/u.exec(parameter.jsonPath);
        if (!match) continue;
        const mode = match[1];
        const conditions = parameter.conditions?.transivers?.[mode];
        const receiver = conditions?.receiver || conditions;
        if (!receiver) continue;
        const rcs = typeof receiver.rcs === "number" ? `，RCS ${receiver.rcs} m²` : "";
        const label = `${parameter.label}（${mode}${rcs}）`;
        add(
          `${sensor.path.split("/").at(-1)}-${mode}-${parameter.label}`,
          label,
          `${parameter.value / 1000} 千米`,
          parameter,
        );
      }
    }
    // The definition itself and the exact aircraft association are separately
    // proved; an aircraft's unrelated receiver never becomes a pod capability.
    for (const path of [equipment.sourcePath, binding.sourcePath])
      sources[path] = facts.sources[path];
    entries.push({
      vehicleId,
      name: option.name,
      loadoutHash: loadoutRevision(loadouts),
      equipmentId: equipment.id,
      sourcePath: equipment.sourcePath,
      bindingPath: binding.sourcePath,
      bindingPointer: binding.jsonPath,
      fields,
    });
  }
}
const unique = [
  ...new Map(
    entries.map((entry) => [`${entry.vehicleId}:${entry.name}:${entry.loadoutHash}`, entry]),
  ).values(),
];
await writeFile(
  resolve(root, "data/loadout-equipment.json"),
  JSON.stringify({
    schemaVersion: 1,
    commit: facts.commit,
    gameVersion: facts.gameVersion,
    sources,
    entries: unique,
    unresolved,
  }) + "\n",
);
console.log(
  `Exact catalog/aircraft equipment supplements: ${unique.length}; unresolved: ${unresolved.length}`,
);
