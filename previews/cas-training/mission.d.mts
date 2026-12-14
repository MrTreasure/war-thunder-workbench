import type { BlkNode } from './blk.mjs';
import type { TrainingGroundUnit } from './local-core.mjs';
export function createMission(scene: unknown, configs: unknown, difficulty: string): {
  nodes: BlkNode[];
  manifest: { groundUnits: TrainingGroundUnit[]; defenseUnits: TrainingGroundUnit[] };
};
