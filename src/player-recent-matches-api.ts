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
// Replays use the shared read-only service; catalog channels do not select API services.
const recentPath = (snapshot: string) =>
  `recent-matches/players/${encodeURIComponent(snapshot)}/recent-matches`;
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
export type ReplayParticipant = {
  key: string;
  nickname: string | null;
  relation: "teammate" | "opponent";
};
export type ReplayKillEvent = {
  participantKey: string;
  direction: "outgoing" | "incoming";
  elapsedSeconds: number;
};
export type RecentMatchRelations = {
  schemaVersion: 1;
  roomId: string;
  participants: ReplayParticipant[];
  killEvents: ReplayKillEvent[] | null;
};

const participantKey = /^[a-f0-9]{32}$/;
export async function readRecentMatchRelations(
  snapshot: string,
  roomId: string,
  signal: AbortSignal,
) {
  if (!/^[0-9]{1,20}$/.test(roomId)) throw Error("对局标识无效。");
  const data = await statsRequest<RecentMatchRelations>(
    `${recentPath(snapshot)}/${roomId}?view=relations`,
    undefined,
    signal,
  );
  const keys = new Set<string>();
  if (
    data.schemaVersion !== 1 ||
    data.roomId !== roomId ||
    !Array.isArray(data.participants) ||
    data.participants.length > 127 ||
    data.participants.some((person) => {
      if (
        !person ||
        !participantKey.test(person.key) ||
        keys.has(person.key) ||
        (person.nickname !== null &&
          (typeof person.nickname !== "string" || person.nickname.length > 256)) ||
        (person.relation !== "teammate" && person.relation !== "opponent")
      )
        return true;
      keys.add(person.key);
      return false;
    }) ||
    (data.killEvents !== null &&
      (!Array.isArray(data.killEvents) ||
        data.killEvents.length > 1024 ||
        data.killEvents.some(
          (event) =>
            !event ||
            !keys.has(event.participantKey) ||
            (event.direction !== "outgoing" && event.direction !== "incoming") ||
            !Number.isFinite(event.elapsedSeconds) ||
            event.elapsedSeconds < 0,
        )))
  ) {
    throw Error("官方对局名单未能核验，请重试。");
  }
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
