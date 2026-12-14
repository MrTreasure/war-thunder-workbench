type Mean = { count: number; value: number | null };
type Stats = { wins: number; kills: Mean; research: Mean; winRate: Mean };
export type BattleAnalytics = {
  country: string;
  mode: string;
  division: string;
  count: number;
  stats: Stats;
  totals: { researchPoints: number | null; silverLions: number | null };
  days: {
    id: string;
    ids: string[];
    stats: Stats;
    comparisons: Record<string, { recent: Mean; prior: Mean; change: number }>;
  }[];
  vehicles: { id: string; battles: number; average: number }[];
  research: {
    id: string;
    kind: "vehicle" | "modification";
    modificationId: string;
    rp: number | null;
  }[];
  progress: {
    latest: string;
    previous: string;
    volume: number;
    average: number;
    total: number;
  } | null;
  insights: string[];
};
export function readBattleReview(value: unknown, uid: string) {
  const data = value as { uid: string; views: BattleAnalytics[] };
  if (data?.uid !== uid) throw Error("对局账号已变化，请重新读取");
  if (!Array.isArray(data.views)) throw Error("对战分析读取失败，请重试");
  return data.views;
}
