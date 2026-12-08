import type { GaijinBattle } from "./gaijin-model";
import { battleEventLabels, type BattleRewards } from "./battle-details-model.ts";

export type BattleSettlementRow = {
  id: string;
  label: string;
  count: number | string | null;
  silver: number | null;
  research: number | null;
};

const sum = (values: (number | null | undefined)[]) => {
  const known = values.filter((value): value is number => value != null);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
};

/** Sum the reported reward components across vehicles, keeping currencies and allocations separate. */
export function battleSettlementRows(battle: GaijinBattle): BattleSettlementRow[] {
  const details = battle.details;
  const labels = {
    ...battleEventLabels,
    airKill: "摧毁空中目标",
    groundKill: "摧毁地面单位",
    hit: "造成伤害",
    streak: "奖励",
  };
  const rows: BattleSettlementRow[] = [];
  for (const kind of Object.keys(labels) as (keyof typeof labels)[]) {
    const events = details?.events.filter((event) => event.kind === kind) || [];
    if (!events.length) continue;
    const reward = (keys: (keyof BattleRewards)[]) =>
      sum(events.flatMap((event) => keys.map((key) => event.rewards[key])));
    rows.push({
      id: kind,
      label: labels[kind],
      count: events.length,
      silver: reward(["slBase", "slPremium", "slBooster"]),
      research: reward(["rpBase", "rpPremium", "rpVehicle", "rpBooster"]),
    });
  }
  const combat = battle.vehicleCombat || [];
  if (combat.length && combat.every((vehicle) => vehicle.deaths !== null))
    rows.push({
      id: "deaths",
      label: "死亡",
      count: sum(combat.map((v) => v.deaths)),
      silver: null,
      research: null,
    });
  if (battle.seconds !== null)
    rows.push({
      id: "duration",
      label: "游戏时长",
      count: `${Math.floor(battle.seconds / 60)}:${Math.floor(battle.seconds % 60)
        .toString()
        .padStart(2, "0")}`,
      silver: null,
      research: null,
    });
  for (const [field, label] of [
    ["rpBase", "基础研发点"],
    ["rpPremium", "高级账号"],
    ["rpBooster", "加成卡"],
    ["rpSkill", "技术加成"],
    ["rankPenaltyRp", "等级差惩罚"],
    ["nationBonusRp", "新国家奖励"],
  ] as const) {
    const value = sum(details?.researchBreakdown.map((row) => row[field]) || []);
    if (value !== null)
      rows.push({
        id: field,
        label,
        count: null,
        silver: null,
        research: field === "rankPenaltyRp" ? -value : value,
      });
  }
  for (const [id, label, value] of [
    ["repair", "自动维修所有载具", sum(details?.repairs.map((row) => row.cost) || [])],
    ["ammunition", "弹药与补给", battle.ammunitionCost],
    ["respawn", "出击费用", battle.respawnCost],
  ] as const) {
    if (value !== null) rows.push({ id, label, count: null, silver: -value, research: null });
  }
  if (battle.score !== null)
    rows.push({ id: "score", label: "得分", count: battle.score, silver: null, research: null });
  return rows;
}
