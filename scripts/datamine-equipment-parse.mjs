// Pure parsing: no network, no writes, no Wiki-derived equipment facts.
import { configPath, walk } from "./datamine-equipment-collect.mjs";
export function parseCSV(text) {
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
      } else quoted = !quoted;
    } else if (!quoted && (c === ";" || c === "\n")) {
      row.push(field.replace(/\r$/, ""));
      field = "";
      if (c === "\n") {
        rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw new Error("Unterminated localization CSV quote");
  if (field || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}
export function localization(body, sourcePath) {
  const rows = parseCSV(body.toString("utf8")),
    header = rows.shift();
  const columns = { zh: "<Chinese>", en: "<English>", ru: "<Russian>", ja: "<Japanese>" };
  for (const name of Object.values(columns))
    if (!header.includes(name)) throw new Error(`Missing language ${name}`);
  const entries = {};
  rows.forEach((r, i) => {
    if (!r[0]) return;
    if (entries[r[0]]) throw new Error(`Duplicate localization ID ${r[0]}`);
    entries[r[0]] = {
      names: Object.fromEntries(
        Object.entries(columns).map(([lang, col]) => [lang, r[header.indexOf(col)] || null]),
      ),
      sourcePath,
      row: i + 2,
    };
  });
  return entries;
}
export function sensorKind(d) {
  const signatures = [];
  let hasRcs = false;
  walk(d.transivers || {}, (o) => {
    if (o.targetSignatureType) signatures.push(o.targetSignatureType);
    if (typeof o.rcs === "number") hasRcs = true;
  });
  if (signatures.includes("optic") || d.designationSourceType === "camera")
    return "optical-tracker";
  if (d.type === "radar" && (hasRcs || signatures.some((s) => s !== "optic"))) return "radar";
  return d.type ? `sensor:${d.type}` : "unknown";
}
const labels = {
  mass: "质量",
  mass_lbs: "配置质量（磅）",
  range: "参考/配置距离",
  rangeMax: "最大配置距离",
  resolution: "夜视配置分辨率",
  angularLimits: "相机配置转角",
  targetingPodFov: "吊舱配置视场",
  targetSignatureType: "目标特征类型",
  active: "主动发射配置",
  rcs: "参考雷达截面积",
  prf: "脉冲重复频率配置",
  opticType: "光学类型",
  nvIndex: "夜视配置索引",
  index: "配置索引",
  targetingPodGun: "瞄准吊舱标记",
  type: "实现枚举",
  laserDesignator: "激光指示器配置",
};
export function parameters(value, source, base = "$") {
  const result = [];
  function visit(v, path, key, ancestors) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k, c] of Object.entries(v)) {
        if (k === "fsms") continue;
        visit(c, `${path}[${JSON.stringify(k)}]`, k, [...ancestors, { key: k, value: c }]);
      }
      return;
    }
    const p = {
      id: path,
      label: labels[key] || `配置 ${key}`,
      value: v,
      sourcePath: source.path,
      jsonPath: path,
      sourceSha256: source.sha256,
      sourceKind: "datamine",
      sources: [source.path],
    };
    if (/^range(?:Max|Min)?$/.test(key)) {
      p.unit = "m";
      p.note = "客户端参考/配置距离，不保证实际探测距离";
      const t = ancestors.find((a) => a.key === "transivers");
      if (t) p.conditions = { transivers: t.value };
    }
    if (key === "mass") p.unit = "kg";
    result.push(p);
  }
  visit(value, base, "", []);
  return result;
}
export function equipmentReferences(obj) {
  const refs = new Set();
  walk(obj, (o) => {
    for (const v of Object.values(o)) {
      const p = configPath(v);
      if (p?.includes("/weapons/equipment/")) refs.add(p);
    }
  });
  return [...refs];
}
export function sensorReferences(obj) {
  const refs = new Set();
  walk(obj, (o) => {
    for (const v of Object.values(o)) {
      const p = configPath(v);
      if (p?.includes("/sensors/")) refs.add(p);
    }
  });
  return [...refs];
}
// Select the smallest enclosing object that has both a Weapon equipment reference and its preset settings.
export function bindings(fm, source) {
  const result = [];
  walk(fm, (o, path) => {
    if (!o.Weapon) return;
    const eq = equipmentReferences(o.Weapon);
    if (!eq.length) return;
    const props = { ...o };
    delete props.Weapon;
    const ps = parameters(props, source, path);
    // A unique engine-designated targeting camera is scoped to this aircraft and a preset explicitly enabling its targeting pod.
    if (o.hasTargetingPod === true && fm.gunnerOpticFps) {
      const cams = [];
      for (const [k, v] of Object.entries(fm.gunnerOpticFps)) {
        for (const [c, cam] of (Array.isArray(v) ? v : [v]).entries())
          if (cam.opticType === "targeting")
            cams.push({
              cam,
              path: `$["gunnerOpticFps"][${JSON.stringify(k)}]${Array.isArray(v) ? `[${c}]` : ""}`,
            });
      }
      if (cams.length === 1) {
        const camera = cams[0];
        ps.push(...parameters(camera.cam, source, camera.path));
        const idx = camera.cam.nvIndex;
        if (Number.isInteger(idx))
          for (const [k, nv] of Object.entries(fm.nightVision || {}))
            if (nv.index === idx)
              ps.push(...parameters(nv, source, `$["nightVision"][${JSON.stringify(k)}]`));
      }
    }
    result.push({
      equipmentPaths: eq,
      jsonPath: path,
      sensorPaths: sensorReferences(o.sensors || {}),
      parameters: ps,
    });
  });
  return result;
}
