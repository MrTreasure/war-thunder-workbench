import type { BlkNode } from './blk.mjs';
export type TrainingGroundUnit = { id: string; team: number; unitClass: string; spawn: { position: number[] } };
export function createLocalMission(scene: unknown, configs: unknown, difficulty?: string, diagnostic?: boolean, aircraftId?: string, loadoutId?: string, options?: { respawnLocation?: 'air' | 'airfield' }): {
  nodes: BlkNode[];
  manifest: { groundUnits: TrainingGroundUnit[]; defenseUnits: TrainingGroundUnit[]; weapons: string; localPlayer: string; missionId: string };
};
