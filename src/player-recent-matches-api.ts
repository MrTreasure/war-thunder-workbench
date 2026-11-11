import { t } from "./i18n/core";
import { statsRequest } from "./player-stats-api";

export type RecentMatchMode = "all" | "ab" | "rb" | "sb";
export type RecentMatch = {
  roomId: string;
  sessionIdHex: string;
  title: string;
  mission: string;
  mode: string;
  category: string;
  startAt: string | null;
  endAt: string | null;
  isCompleted: boolean;
  selfTeam: number | null;
  result: null;
  replayUrl: string;
};
export type RecentMatches = {
  schemaVersion: 1;
  uid: string;
  page: number;
  pageSize: number;
  total: number | null;
  hasMore: boolean;
  fetchedAt: string;
  source: string;
  status: "ready" | "stale";
  items: RecentMatch[];
};
export type RecentMatchStats = {
  kills: number | null;
  groundKills: number | null;
  humanKills: number | null;
  navalKills: number | null;
  assists: number | null;
  deaths: number | null;
  captureZone: number | null;
  score: number | null;
  awardDamage: number | null;
  missileEvades: number | null;
  shellInterceptions: number | null;
  team: number | null;
};
export type RecentMatchDetails = {
  schemaVersion: 1;
  uid: string;
  roomId: string;
  fetchedAt: string;
  source: string;
  stats: RecentMatchStats;
  result: null;
  researchPoints: null;
  silverLions: null;
};
const preview = import.meta.env.VITE_WT_CATALOG_SOURCE === "preview";
const recentPath = (snapshot: string) =>
  `${preview ? "recent-matches-preview/" : ""}players/${encodeURIComponent(snapshot)}/recent-matches`;
export async function readRecentMatches(
  snapshot: string,
  uid: string,
  page: number,
  mode: RecentMatchMode,
  signal: AbortSignal,
) {
  const data = await statsRequest<RecentMatches>(
    `${recentPath(snapshot)}?page=${page}&mode=${mode}`,
    undefined,
    signal,
  );
  if (
    data.schemaVersion !== 1 ||
    data.uid !== uid ||
    data.page !== page ||
    !Array.isArray(data.items) ||
    data.items.length > 20 ||
    data.items.some((item) => !/^[0-9]{1,20}$/.test(item.roomId))
  )
    throw Error(t("最近战绩数据不完整，请重试。"));
  return data;
}
export async function readRecentMatchDetails(
  snapshot: string,
  uid: string,
  roomId: string,
  signal: AbortSignal,
) {
  if (!/^[0-9]{1,20}$/.test(roomId)) throw Error(t("对局标识无效。"));
  const data = await statsRequest<RecentMatchDetails>(
    `${recentPath(snapshot)}/${roomId}`,
    undefined,
    signal,
  );
  if (data.schemaVersion !== 1 || data.uid !== uid || data.roomId !== roomId || !data.stats)
    throw Error(t("对局详情身份不一致，请重新打开。"));
  return data;
}
export function recentReplayUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "warthunder.com" &&
      /^\/(?:en|zh|ru|ja)\/tournament\/replay\/[0-9]+\/?$/.test(url.pathname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}
