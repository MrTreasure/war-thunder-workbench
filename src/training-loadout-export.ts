import registry from "../data/training-loadout-bindings.json" with { type: "json" };
import nativeRegistry from "../data/cas-local-player-presets.json" with { type: "json" };
import {
  checkLoadout,
  loadoutRevision,
  validLoadoutPlan,
  presetKey,
  type LoadoutPlan,
} from "./loadouts.ts";
import { loadoutConfigurationKey } from "./loadout-library.ts";
import type { WikiLoadouts } from "./models";

export type TrainingLoadoutBinding = {
  vehicleId: string;
  configurationKey: string;
  nativePresetId: string;
  nativeSourceSHA256: string;
  /** One explicitly reviewed link per selected Wiki station. */
  stations: { wikiStation: string; nativeSlot: number; nativeSlotPreset: string }[];
  sourceURL: string;
  sourceSHA256: string;
};
type NativePreset = {
  id?: string;
  weapons: string;
  modifications: string[];
  armament: string;
  source: { sha256: string; url: string };
  proof?: { slots: { slot: number; slotPreset: string }[] };
};
export type TrainingLoadoutResolution =
  | { status: "unsupported"; code: string; reason: string }
  | {
      status: "exact-native-preset";
      vehicleId: string;
      presetId: string;
      weapons: string;
      modifications: string[];
      armament: string;
      configurationKey: string;
      evidence: { sourceURL: string; sourceSHA256: string; nativeSourceSHA256: string };
    };
const unsupported = (code: string, reason: string): TrainingLoadoutResolution => ({
  status: "unsupported",
  code,
  reason,
});

/** Native evidence is supplied by the versioned registry, never inferred from
 * aggregate ammunition counts or supplied by a remote share author. */
export function resolveTrainingLoadoutAgainstEvidence(
  vehicleId: string,
  plan: LoadoutPlan,
  snapshot: WikiLoadouts,
  bindings: readonly TrainingLoadoutBinding[],
  presets: readonly NativePreset[],
): TrainingLoadoutResolution {
  if (!validLoadoutPlan(plan)) return unsupported("INVALID_PLAN", "挂载方案格式不完整，无法导出。");
  if (plan.vehicleId !== vehicleId || snapshot.vehicleId !== vehicleId)
    return unsupported("VEHICLE_MISMATCH", "挂载方案、资料快照与所选机型不一致。");
  if (plan.sourceHash !== loadoutRevision(snapshot) || plan.sourceDate !== snapshot.checkedAt)
    return unsupported(
      "SOURCE_CHANGED",
      "方案来源与资料快照不一致，请在模拟挂载中重新核对并保存。",
    );
  const check = checkLoadout(snapshot, plan.mounts, plan.preset);
  if (check.issues.length)
    return unsupported("INVALID_LOADOUT", check.issues.map((issue) => issue.message).join("；"));
  if (!presets.length) return unsupported("NO_NATIVE_AIRCRAFT", "该机型尚无已核验的原生任务挂载。");
  if (plan.preset !== null && !snapshot.presets.some((item) => presetKey(item) === plan.preset))
    return unsupported("PRESET_CHANGED", "方案中的Wiki预设已变化，无法确认原生挂载。");
  const configurationKey = loadoutConfigurationKey(plan);
  const matches = bindings.filter(
    (item) => item.vehicleId === vehicleId && item.configurationKey === configurationKey,
  );
  if (!matches.length)
    return unsupported(
      plan.preset === null ? "NO_VERIFIED_STATION_BINDING" : "NO_VERIFIED_PRESET_BINDING",
      plan.preset === null
        ? "该自定义方案尚无已核验的Wiki挂点到游戏原生挂点映射，无法精确导出；未替换为固定预设。"
        : "该Wiki预设尚未与游戏原生任务预设建立精确映射，无法导出；未按弹药总数替换。",
    );
  if (matches.length !== 1)
    return unsupported("AMBIGUOUS_BINDING", "该方案的原生映射存在歧义，无法导出。");
  const binding = matches[0];
  const native = presets.filter(
    (item) =>
      (item.id || item.weapons) === binding.nativePresetId &&
      item.source.sha256 === binding.nativeSourceSHA256,
  );
  const mappedStations = new Set(binding.stations.map((item) => item.wikiStation));
  if (
    native.length !== 1 ||
    !/^[a-f0-9]{64}$/.test(binding.sourceSHA256) ||
    !/^https:\/\//.test(binding.sourceURL) ||
    mappedStations.size !== binding.stations.length ||
    plan.mounts.length !== mappedStations.size ||
    plan.mounts.some((item) => !mappedStations.has(item.station)) ||
    new Set(binding.stations.map((item) => item.nativeSlot)).size !== binding.stations.length ||
    binding.stations.some(
      (item) =>
        !native[0].proof?.slots.some(
          (slot) => slot.slot === item.nativeSlot && slot.slotPreset === item.nativeSlotPreset,
        ),
    )
  )
    return unsupported("NATIVE_EVIDENCE_CHANGED", "原生预设或挂点映射证据已变化，无法精确导出。");
  return {
    status: "exact-native-preset",
    vehicleId,
    presetId: binding.nativePresetId,
    weapons: native[0].weapons,
    modifications: [...native[0].modifications],
    armament: native[0].armament,
    configurationKey,
    evidence: {
      sourceURL: binding.sourceURL,
      sourceSHA256: binding.sourceSHA256,
      nativeSourceSHA256: binding.nativeSourceSHA256,
    },
  };
}

export function resolveTrainingLoadout(
  vehicleId: string,
  plan: LoadoutPlan,
  snapshot: WikiLoadouts,
): TrainingLoadoutResolution {
  const aircraft = (
    nativeRegistry.aircraft as Record<string, NativePreset & { loadouts?: NativePreset[] }>
  )[vehicleId];
  return resolveTrainingLoadoutAgainstEvidence(
    vehicleId,
    plan,
    snapshot,
    registry.bindings as TrainingLoadoutBinding[],
    aircraft?.loadouts ?? (aircraft ? [aircraft] : []),
  );
}
