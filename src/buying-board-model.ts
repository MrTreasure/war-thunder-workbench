export const channels = { ge: "金鹰", pack: "礼包", market: "GJN" };
export const modes = { ab: "街机", rb: "历史", sb: "全真" };
export const metrics = {
  owners: "拥有量",
  winRate: "生涯胜率",
  medianEfficiency: "效率分中位数",
  killsPerBattle: "场均击杀",
  medianDeathsPerBattle: "场均死亡中位数",
  airKillsPerBattle: "场均对空击杀",
  groundKillsPerBattle: "场均对地击杀",
  navalKillsPerBattle: "场均对海击杀",
};
export type Channel = keyof typeof channels;
export type Mode = keyof typeof modes;
export type MetricName = keyof typeof metrics;
export type BoardSection = {
  id: string;
  title: string;
  channel?: Channel;
  metric: MetricName;
  mode: Mode;
  homeLimit: number;
};
export const buyingDetailLimit = 50;
const defaultSections: BoardSection[] = (Object.keys(channels) as Channel[]).map((channel) => ({
  id: channel,
  title: channels[channel],
  channel,
  metric: "owners",
  mode: "rb",
  homeLimit: 5,
}));
export function buyingSections(raw: unknown): BoardSection[] {
  if (!Array.isArray(raw)) return defaultSections;
  const ids = new Set<string>();
  return raw.slice(0, 12).filter((section): section is BoardSection => {
    if (!section || typeof section !== "object") return false;
    const { id, title, channel, metric, mode, homeLimit } = section;
    if (
      typeof id !== "string" ||
      !/^[a-z][a-z0-9-]{0,39}$/.test(id) ||
      ids.has(id) ||
      typeof title !== "string" ||
      !title.trim() ||
      Array.from(title).length > 24 ||
      (channel !== undefined &&
        (typeof channel !== "string" || !Object.hasOwn(channels, channel))) ||
      typeof metric !== "string" ||
      !Object.hasOwn(metrics, metric) ||
      typeof mode !== "string" ||
      !Object.hasOwn(modes, mode) ||
      !Number.isInteger(homeLimit) ||
      homeLimit < 1 ||
      homeLimit > 20
    )
      return false;
    ids.add(id);
    return true;
  });
}
export type Samples = Partial<
  Record<
    Mode,
    Partial<
      Record<
        Exclude<MetricName, "owners">,
        {
          value: number;
          players: number;
          battles: number;
        } | null
      >
    >
  >
>;
export type Row = {
  id: string;
  channel: Channel;
  country: string;
  category: string;
  rank: string;
  role: string | null;
  owners: number;
  ownershipRate: number;
  modes: Samples;
};
export const measure = (row: { owners: number; modes: Samples }, mode: Mode, metric: MetricName) =>
  metric === "owners" ? undefined : row.modes[mode]?.[metric];
const comparisonMetrics = ["owners", "winRate", "killsPerBattle", "medianEfficiency"] as const;
export function buyingComparison(row: Row, mode: Mode, primary: MetricName) {
  return comparisonMetrics
    .filter((metric) => metric !== primary)
    .slice(0, 3)
    .map((metric) => {
      const value = metric === "owners" ? row.owners : measure(row, mode, metric)?.value;
      return { metric, value: typeof value === "number" && Number.isFinite(value) ? value : null };
    });
}
export const boardNumber = (value: number, metric: MetricName) =>
  value.toLocaleString("zh-CN", { maximumFractionDigits: metric === "owners" ? 0 : 2 }) +
  (metric === "winRate" ? "%" : "");
export function rankVehicles(rows: Row[], mode: Mode, metric: MetricName, limit: number) {
  return rows
    .flatMap((row) => {
      if (metric === "owners") return [{ row, value: row.owners, battles: 0 }];
      const sample = measure(row, mode, metric);
      return sample ? [{ row, value: sample.value, battles: sample.battles }] : [];
    })
    .sort(
      (left, right) =>
        (metric === "medianDeathsPerBattle"
          ? left.value - right.value
          : right.value - left.value) ||
        right.battles - left.battles ||
        left.row.id.localeCompare(right.row.id),
    )
    .slice(0, limit)
    .map(({ row }) => row);
}
export const displayDate = (value: string) =>
  new Date(value).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
export type BuyingSnapshot = { id: string; game_version: string; as_of: string };
export function latestBuyingSnapshotDays(items: readonly BuyingSnapshot[] = []) {
  const days = new Map<string, BuyingSnapshot & { date: string }>();
  for (const item of items) {
    if (!Number.isFinite(Date.parse(item.as_of))) continue;
    const date = displayDate(item.as_of);
    if (!days.has(date)) days.set(date, { ...item, date });
  }
  return [...days.values()];
}
export const buyingTreeLink = ({
  id,
  country,
  category,
}: Pick<Row, "id" | "country" | "category">) =>
  `#/tree?${new URLSearchParams({ country, category, target: id })}`;
