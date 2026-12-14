export const battleEventLabels = {
  airKill: "击毁飞机",
  groundKill: "击毁地面载具",
  assist: "助攻",
  critical: "重伤",
  hit: "命中",
  capture: "占领战区",
  scout: "侦察",
  scoutCritical: "侦察协助重伤",
  scoutKill: "侦察协助击毁",
  streak: "连杀奖励",
} as const;
export const battleRewardLabels = {
  rpBase: "基础研发",
  rpPremium: "高账研发",
  rpVehicle: "载具加成",
  rpBooster: "加成研发",
  slBase: "基础银狮",
  slPremium: "高账银狮",
  slBooster: "加成银狮",
} as const;
export type BattleRewards = Partial<Record<keyof typeof battleRewardLabels, number>>;
export type BattleEvent = {
  kind: keyof typeof battleEventLabels;
  unitId: string | null;
  targetId: string | null;
  weaponId: string | null;
  ammunitionId: string | null;
  seconds: number | null;
  score: number | null;
  capturePercent: number | null;
  uav: boolean;
  rewards: BattleRewards;
};
export type ResearchBreakdown = {
  unitId: string | null;
  targetId: string | null;
  modificationId: string | null;
  earnedRp: number | null;
  vehicleRp: number | null;
  rankPenaltyPercent: number | null;
  rankPenaltyRp: number | null;
  nationBonusPercent: number | null;
  nationBonusRp: number | null;
  rpBase: number | null;
  rpPremium: number | null;
  rpBooster: number | null;
  rpSkill: number | null;
};
export type BattleDetailsData = {
  activity: number | null;
  settlement?: {
    activeSL: number | null;
    activeRP: number | null;
    playedSeconds: number | null;
    playRP: number | null;
    missionSL: number | null;
    skillRP: number | null;
  };
  events: BattleEvent[];
  researchBreakdown: ResearchBreakdown[];
  conditions: { unitId: string; condition: number | null; sparesUsed: number | null }[];
  repairs: { unitId: string | null; cost: number | null }[];
};
const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const unit = (v: unknown) =>
  typeof v === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(v) ? v : null;
export function readBattleDetails(value: unknown): BattleDetailsData | undefined {
  const d = object(value);
  if (d.schemaVersion !== 1) return undefined;
  const activity = number(d.activity);
  const settlement = object(d.settlement);
  return {
    settlement: d.settlement
      ? {
          activeSL: number(settlement.activeSL),
          activeRP: number(settlement.activeRP),
          playedSeconds: number(settlement.playedSeconds),
          playRP: number(settlement.playRP),
          missionSL: number(settlement.missionSL),
          skillRP: number(settlement.skillRP),
        }
      : undefined,
    activity: activity !== null && activity <= 1 ? activity : null,
    events: array(d.events).flatMap((v) => {
      const r = object(v);
      if (typeof r.kind !== "string" || !Object.hasOwn(battleEventLabels, r.kind)) return [];
      const rewards: BattleRewards = {};
      for (const key of Object.keys(battleRewardLabels) as (keyof BattleRewards)[]) {
        const n = number(object(r.rewards)[key]);
        if (n !== null) rewards[key] = n;
      }
      return [
        {
          kind: r.kind as BattleEvent["kind"],
          unitId: unit(r.unitId),
          targetId: unit(r.targetId),
          weaponId: unit(r.weaponId),
          ammunitionId: unit(r.ammunitionId),
          seconds: number(r.seconds),
          score: number(r.score),
          capturePercent: number(r.capturePercent),
          uav: r.uav === true,
          rewards,
        },
      ];
    }),
    researchBreakdown: array(d.researchBreakdown).map((v) => {
      const r = object(v);
      return {
        unitId: unit(r.unitId),
        targetId: unit(r.targetId),
        modificationId: unit(r.modificationId),
        earnedRp: number(r.earnedRp),
        vehicleRp: number(r.vehicleRp),
        rankPenaltyPercent: number(r.rankPenaltyPercent),
        rankPenaltyRp: number(r.rankPenaltyRp),
        nationBonusPercent: number(r.nationBonusPercent),
        nationBonusRp: number(r.nationBonusRp),
        rpBase: number(r.rpBase),
        rpPremium: number(r.rpPremium),
        rpBooster: number(r.rpBooster),
        rpSkill: number(r.rpSkill),
      };
    }),
    conditions: array(d.conditions).flatMap((v) => {
      const r = object(v),
        id = unit(r.unitId);
      return id
        ? [{ unitId: id, condition: number(r.condition), sparesUsed: number(r.sparesUsed) }]
        : [];
    }),
    repairs: array(d.repairs).flatMap((v) => {
      const r = object(v),
        id = unit(r.unitId);
      return number(r.cost) !== null ? [{ unitId: id, cost: number(r.cost) }] : [];
    }),
  };
}
