import scene from "../previews/cas-training/data/japan-scene.json" with { type: "json" };
import configs from "../previews/cas-training/data/units.json" with { type: "json" };
import roomAirfields from "../data/cas-room-airfields.json" with { type: "json" };
import airport from "../data/cas-airfields.json" with { type: "json" };
import players from "../data/cas-local-player-presets.json" with { type: "json" };
import { resolveTrainingLoadout } from "./training-loadout-export.ts";
import type { TrainingDownloadSelection } from "./TrainingPlayerConfiguration";

export const trainingDifficulties = ["introduction", "standard", "pressure"] as const;
export type TrainingDifficulty = (typeof trainingDifficulties)[number];
export type NativeTrainingLoadout = { id: string; label: string; weaponPreset: string };
type AircraftPreset = {
  id?: string;
  label: string;
  weapons: string;
  armament: string;
  loadouts?: { id?: string; weapons: string; armament: string }[];
};
const presets = players.aircraft as Record<string, AircraftPreset>;

export function getTrainingLoadouts(aircraftId: string): NativeTrainingLoadout[] {
  const aircraft = presets[aircraftId];
  if (!aircraft) return [];
  return (aircraft.loadouts || [aircraft]).map((item) => ({
    id: item.id || item.weapons,
    label: item.armament,
    weaponPreset: item.weapons,
  }));
}

export function getCasDeployment(difficulty: string) {
  if (!trainingDifficulties.includes(difficulty as TrainingDifficulty))
    throw Error("无效的训练难度。");
  const count = difficulty === "introduction" ? 16 : difficulty === "pressure" ? 14 : 15,
    defenses = difficulty === "introduction" ? 0 : difficulty === "pressure" ? 2 : 1;
  const groundUnits = [1, 2].flatMap((team) => [
    ...scene.groundSpawns
      .filter((point) => point.team === team)
      .slice(0, count)
      .map((point, index) => ({
        id: `tank_${team}_${index + 1}`,
        team,
        unitClass: team === 1 ? configs.friendlyTank.unitClass : configs.enemyTank.unitClass,
        label: `${team === 1 ? configs.friendlyTank.label : configs.enemyTank.label} · ${index + 1}`,
        position: point.position,
        role: "tank" as const,
      })),
    ...scene.defenseSpawns
      .filter((point) => point.team === team)
      .slice(0, defenses)
      .map((point, index) => {
        const config =
          team === 1
            ? configs.friendlyGunDefense
            : difficulty !== "introduction" && index === 0
              ? configs.missileDefense
              : configs.gunDefense;
        return {
          id: `defense_${team}_${index + 1}`,
          team,
          unitClass: config.unitClass,
          label: config.label,
          position: point.position,
          role: "air-defense" as const,
        };
      }),
  ]);
  return {
    groundUnits,
    airfield: { id: airport.friendly.name, position: airport.friendly.tm[3] },
    airSpawn: {
      id: "air_spawn_1",
      position: scene.airSpawns.find((point) => point.team === 1)!.position,
    },
    airfields: roomAirfields.entries.map(entry => ({id: entry.unit.name, team: entry.unit.props.army, position: entry.unit.tm[3], label: `${entry.unit.props.army === 1 ? "A方" : "B方"}${entry.kind === "helipad" ? "直升机坪" : "机场"}`})),
    airSpawns: scene.airSpawns.map(point => ({id: `air_spawn_${point.team}`, team: point.team, position: point.position, label: `${point.team === 1 ? "A方" : "B方"}空中出生点`})),
    objective: scene.objective,
  };
}

export async function buildCasTraining(
  selection: TrainingDownloadSelection,
  ownedIds: ReadonlySet<string>,
) {
  const { difficulty, aircraftId, loadoutId } = selection;
  if (!trainingDifficulties.includes(difficulty as TrainingDifficulty))
    throw Error("无效的训练难度。");
  if (!ownedIds.has(aircraftId)) throw Error("请选择当前账号已拥有的飞机。");
  const custom = selection.loadoutSelection;
  const resolved = custom ? resolveTrainingLoadout(aircraftId, custom.plan, custom.snapshot) : null;
  if (resolved?.status === "unsupported") throw Error(resolved.reason);
  const effectiveLoadoutId = resolved?.status === "exact-native-preset" ? resolved.presetId : loadoutId;
  const loadout = getTrainingLoadouts(aircraftId).find((item) => item.id === effectiveLoadoutId);
  if (!loadout) throw Error("所选飞机挂载尚未核对，无法导出。");
  const [{ createLocalMission }, { write, parse }] = await Promise.all([
    import("../previews/cas-training/local-core.mjs"),
    import("../previews/cas-training/blk.mjs"),
  ]);
  const result = createLocalMission(scene, configs, difficulty, false, aircraftId, effectiveLoadoutId, {respawnLocation: selection.respawnLocation || "air"});
  if (
    result.manifest.weapons !== loadout.weaponPreset ||
    result.manifest.localPlayer !== aircraftId
  )
    throw Error("任务配置与确认内容不一致。");
  const text = write(result.nodes);
  parse(text);
  const bytes = new TextEncoder().encode(text);
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
  return {
    filename: `cas-japan-${aircraftId}-${difficulty}.${hash.slice(0, 16)}.blk`,
    blob: new Blob([bytes], { type: "text/plain;charset=utf-8" }),
    sha256: hash,
  };
}

export function downloadTrainingArtifact(artifact: Awaited<ReturnType<typeof buildCasTraining>>) {
  const url = URL.createObjectURL(artifact.blob),
    link = document.createElement("a");
  link.href = url;
  link.download = artifact.filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
