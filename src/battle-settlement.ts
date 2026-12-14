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
    critical: "造成致命伤害",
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
  const settlement = details?.settlement;
  const positive = (value: number | null | undefined) => (value && value > 0 ? value : null);
  const activeSilver = positive(settlement?.activeSL);
  const activeResearch = positive(settlement?.activeRP);
  if (activeSilver || activeResearch)
    rows.push({
      id: "activity",
      label: "活跃时长",
      count: null,
      silver: activeSilver,
      research: activeResearch,
    });
  const seconds = positive(settlement?.playedSeconds);
  const playRP = positive(settlement?.playRP);
  if (seconds || playRP)
    rows.push({
      id: "duration",
      label: "游戏时长",
      count: seconds
        ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
        : null,
      silver: null,
      research: playRP,
    });
  if (positive(settlement?.missionSL) && battle.win !== null)
    rows.push({
      id: "mission",
      label: battle.win ? "获胜奖励" : "战败奖励",
      count: null,
      silver: settlement!.missionSL,
      research: null,
    });
  const skill =
    positive(settlement?.skillRP) ??
    positive(sum(details?.researchBreakdown.map((row) => row.rpSkill) ?? []));
  if (skill)
    rows.push({ id: "rpSkill", label: "技术加成", count: null, silver: null, research: skill });
  const bonus = positive(sum(details?.researchBreakdown.map((row) => row.nationBonusRp) ?? []));
  if (bonus)
    rows.push({
      id: "nationBonusRp",
      label: "新国家奖励",
      count: null,
      silver: null,
      research: bonus,
    });
  if (settlement && rows.length) {
    const silver =
      battle.silverLions === null
        ? null
        : positive(battle.silverLions - rows.reduce((total, row) => total + (row.silver ?? 0), 0));
    const research =
      battle.researchPoints === null
        ? null
        : positive(
            battle.researchPoints -
              rows.reduce(
                (total, row) => total + (row.id === "nationBonusRp" ? 0 : (row.research ?? 0)),
                0,
              ),
          );
    if (silver || research)
      rows.push({ id: "other", label: "其他奖励", count: null, silver, research });
  }
  if (battle.silverLions !== null || battle.researchPoints !== null)
    rows.push({
      id: "gross",
      label: "收益",
      count: null,
      silver: battle.silverLions,
      research: battle.researchPoints,
    });
  let costs = 0;
  for (const [id, label, value] of [
    ["repair", "自动维修所有载具", sum(details?.repairs.map((row) => row.cost) || [])],
    ["ammunition", "自动购买补给弹药与乘员补充", battle.ammunitionCost],
    ["respawn", "出击费用", battle.respawnCost],
  ] as const) {
    if (value === null || value === 0) continue;
    costs += value;
    rows.push({ id, label, count: null, silver: -value, research: null });
  }
  if (settlement && battle.silverLions !== null)
    rows.push({
      id: "net",
      label: "总计",
      count: null,
      silver: battle.silverLions - costs,
      research: battle.researchPoints,
    });
  return rows;
}
