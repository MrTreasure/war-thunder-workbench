import type { BlkNode } from './blk.mjs';
import type { TrainingGroundUnit } from './local-core.mjs';

export function createRoomMission(scene: unknown, configs: unknown, difficulty?: string): {
  nodes: BlkNode[];
  manifest: {
    missionId: string;
    title: string;
    mode: 'custom-battle';
    playerSelection: string;
    groundUnits: TrainingGroundUnit[];
    defenseUnits: TrainingGroundUnit[];
    playerSlots: { total: number; perTeam: number; countPerArmada: number; idsByTeam: Record<1 | 2, string[]>; admission: string };
    playerRespawnDelaySeconds: number;
    playerRespawnDelayScope: string;
    aiRespawns: unknown;
    airfields: unknown;
    validation: string;
  };
};
