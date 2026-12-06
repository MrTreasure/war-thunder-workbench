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

export function recentMatchDuration({ startAt, endAt, isCompleted }: Pick<RecentMatch, "startAt" | "endAt" | "isCompleted">) {
  if (!isCompleted || !startAt || !endAt) return null;
  const elapsed = Date.parse(endAt) - Date.parse(startAt);
  if (!Number.isFinite(elapsed) || elapsed <= 0) return null;
  const total = Math.floor(elapsed / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, "0");
  return {
    iso: `PT${total}S`,
    label: `${hours ? `${hours} 小时 ` : ""}${minutes} 分 ${seconds} 秒`,
  };
}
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
    throw Error("最近战绩数据不完整，请重试。");
  return data;
}
export type ReplayParticipant = {
  key: string;
  nickname: string | null;
  relation: "teammate" | "opponent";
};
export type ReplayNicknameCandidate = { slot: number; nickname: string };

export async function reviewReplayNicknames(
  snapshot: string,
  roomId: string,
  roster: ReplayNicknameCandidate[],
  signal: AbortSignal,
): Promise<number[]> {
  if (!/^snap_[A-Za-z0-9_-]{10,60}$/u.test(snapshot) || !/^[1-9][0-9]{0,19}$/u.test(roomId))
    throw Error("录像审核请求标识无效。");
  const result = await statsRequest<{ version: 1; roomId: string; approvedSlots: number[] }>(
    `replay-nickname-review-preview/players/${snapshot}/recent-matches/${roomId}/nickname-review`,
    { version: 1, roster },
    signal,
  );
  const submittedSlots = new Set(roster.map(({ slot }) => slot));
  if (result?.version !== 1 || result.roomId !== roomId || !Array.isArray(result.approvedSlots) ||
      result.approvedSlots.some((slot) => !submittedSlots.has(slot)) ||
      new Set(result.approvedSlots).size !== result.approvedSlots.length) throw Error("录像审核结果无效。");
  return result.approvedSlots;
}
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
