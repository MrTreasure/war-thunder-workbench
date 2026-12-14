import catalog from "../data/datamine-weapons.json" with { type: "json" };

export type DatamineWeaponParameters = {
  guidanceType: string | null;
  seekerKind: string | null;
  radarActive: boolean | null;
  datalink: boolean | null;
  inertialNavigation: boolean | null;
  lockAfterLaunch: boolean | null;
  motorDurationSeconds: number | null;
  sustainDurationSeconds: number | null;
  lockDistanceMetres: number | null;
};
export type DatamineWeaponSnapshot = {
  id: string;
  gameVersion: string;
  source: {
    repository: string;
    commit: string;
    path: string;
    url: string;
    checkedAt: string;
    sha256: string;
    bytes: number;
    parserVersion: string;
  };
  parameters: DatamineWeaponParameters;
};
type Entry = {
  id: string;
  weaponId: string;
  name: string;
  status: string;
  source: DatamineWeaponSnapshot["source"] | null;
  parameters: DatamineWeaponParameters | null;
};
export const datamineWeaponNotice = catalog.notice;
const entries = catalog.weapons as unknown as Entry[];
export function datamineWeaponSnapshot(option: {
  name: string;
  weaponId?: string | null;
}): DatamineWeaponSnapshot | null {
  const name = option.name
    .normalize("NFKC")
    .replace(/^\s*\d+\s*×\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  const entry = entries.find((item) => item.weaponId === option.weaponId && item.name === name);
  if (!entry || entry.status !== "available" || !entry.source || !entry.parameters) return null;
  return structuredClone({
    id: entry.id,
    gameVersion: catalog.gameVersion,
    source: entry.source,
    parameters: entry.parameters,
  });
}
const fields = [
  ["guidanceType", "配置制导类型", ""],
  ["seekerKind", "导引头配置类型", ""],
  ["radarActive", "雷达导引头主动配置", ""],
  ["datalink", "数据链配置", ""],
  ["inertialNavigation", "惯性导航配置", ""],
  ["lockAfterLaunch", "发射后锁定配置", ""],
  ["motorDurationSeconds", "发动机燃烧时间（配置）", "秒"],
  ["sustainDurationSeconds", "后续推进阶段时长（配置）", "秒"],
  ["lockDistanceMetres", "导引头锁定距离（配置）", "米"],
] as const;
export function datamineWeaponRows(snapshot: DatamineWeaponSnapshot | null | undefined) {
  return fields.map(([key, label, unit]) => {
    const raw = snapshot?.parameters[key];
    const value =
      raw === null || raw === undefined
        ? null
        : typeof raw === "boolean"
          ? raw
            ? "是"
            : "否"
          : typeof raw === "number"
            ? `${raw} ${unit}`
            : { radar: "雷达", optical: "光学" }[raw] || raw;
    return { id: `datamine-${key}`, label: `配置 · ${label}`, value };
  });
}
