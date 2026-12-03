import { readStatsTabSession, writeStatsTabSession } from "./stats-tab-session";
import { getLocale } from "./i18n/core";
import settings from "./config/player-stats.json";
import branding from "../data/branding.json";
import reportAssets from "../data/player-report-assets.json";
import type { ReportStyle } from "./player-report-style";
export type Ratio = number | "∞" | null;
export type Metrics = {
  efficiencyVersion?: string;
  knownKills: number | null;
  kd: Ratio;
  airKd: Ratio;
  groundKd: Ratio;
  navalKd: Ratio;
  kr: Ratio;
  efficiency: number | null;
  smallSample: boolean;
  partialKills: boolean;
};
export type Counters = {
  battles: number | null;
  wins: number | null;
  sorties: number | null;
  deaths: number | null;
  airKills: number | null;
  groundKills: number | null;
  navalKills: number | null;
  silverLions?: number | null;
  researchPoints?: number | null;
  winRate?: number | null;
};
export type Branch = Metrics &
  Counters & {
    id: string;
    label: string;
    vehicleCount: number;
    kdKills: number | null;
    kdDeaths: number | null;
    kdCoverage: number;
  };
export type RadarAxis = { label: string; value: Ratio; score: number | null; unit: string };
export type PlayerMode = Metrics &
  Counters & { id: "ab" | "rb" | "sb"; branches: Branch[]; radar: RadarAxis[] };
export type PlayerCandidate = { uid: string; nickname: string; avatar: string | null };
export type PlayerVehicle = Metrics &
  Counters & {
    id: string;
    name: string;
    country: string | null;
    category: string | null;
    rank: string | null;
    mode: string;
    image: string;
    thumbnail: string;
  };
export type PlayerProfile = {
  contentSafetyVersion?: string;
  nicknameHidden?: boolean;
  stale?: boolean;
  staleReason?: string;
  localOnly?: boolean;
  uid: string;
  nickname: string;
  level: number | null;
  clanTag: string | null;
  avatar: string | null;
  avatarKey: string;
  avatarFrameKey?: string | null;
  profileBackgroundKey?: string | null;
  source: string;
  fetchedAt: string;
  expiresAt: string;
  snapshotId: string;
  cached: boolean;
  notice: string;
  countries: {
    id: string;
    name: string;
    owned: number | null;
    elite: number | null;
    flag: string;
  }[];
  modes: PlayerMode[];
  vehicles: PlayerVehicle[];
};
export type Background = {
  id: string;
  title: string;
  category: string;
  era: string;
  source: string;
  thumbnail: string;
  sourcePage: string;
  local?: boolean;
};
export type StatsConfig = {
  assets: { backgrounds: Background[]; avatarBase: string; armyBase: string };
  rules: { efficiency: { description: string; notice: string }; radar: { notice: string } };
  settings: {
    cacheTtlSeconds: number;
    queryLimit: number;
    reportLimit: number;
    roleLimits?: Partial<
      Record<
        "guest" | "user",
        {
          queryLimit?: number | null;
          reportLimit?: number | null;
          valuationLimit?: number | null;
        }
      >
    >;
  };
};
export type StatsSession = {
  user: {
    linkedAccounts?: {
      provider: string;
      providerUserId?: string | null;
      displayName: string | null;
      avatarUrl: string | null;
    }[];
    id: string;
    displayName?: string;
    email?: string;
    isSuperAdmin?: boolean;
    applicationRole?: "user" | "tester" | "admin";
    avatarUrl?: string | null;
    avatarFallbackUrl?: string | null;
    avatarId?: string | null;
    avatarSource?: string;
  } | null;
  role: "guest" | "user" | "superadmin";
  unlimited: boolean;
  gold?: {
    enabled: boolean;
    preview?: boolean;
    dailyGrant: number;
    cumulative: boolean;
    grantedToday: boolean;
    nextGrantAt: string;
  };
  credits?: {
    enabled: boolean;
    total: number | null;
    remaining: number | null;
    used: number;
    reserved: number;
    costs: { query: number; report: number; valuation: number };
  };
  query: { used: number; reserved: number };
  report: { used: number; reserved: number };
  valuation?: { used: number; reserved: number };
  limits: {
    queryLimit: number | null;
    reportLimit: number | null;
    valuationLimit?: number | null;
    cacheTtlSeconds: number;
  };
};
export type ReportScope = {
  country: string;
  category: string;
  countryLabel: string;
  categoryLabel: string;
};
export type ReportPayload = {
  efficiencyVersion?: string;
  previousEfficiencyVersion?: string;
  analysis?: { style: ReportStyle; label: string; customStyle?: string };
  career?: PlayerMode;
  recentMatches?: { available: boolean; notice: string; source?: string };
  scope?: ReportScope;
  player: Pick<
    PlayerProfile,
    "uid" | "nickname" | "level" | "avatar" | "avatarKey" | "avatarFrameKey" | "clanTag"
  >;
  fetchedAt: string;
  mode: string;
  top5: PlayerVehicle[];
  totals: Metrics & Counters;
  branches: Branch[];
  suggestedBackground: string;
  silverCoverage: number;
};
export type StatsReport = {
  id: string;
  status: "preview" | "queued" | "running" | "ready" | "failed";
  payload: ReportPayload;
  review: { title: string; speech: string; model?: string } | null;
  error: string | null;
  createdAt?: string;
};
const DEVICE = "wt-stats-device-v1",
  SESSION = "wt-stats-session-v1";
export class StatsError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(
      message === "排队时间过长，请重新提交；尚未扣除查询次数"
        ? "排队时间过长，请重新提交；未扣红票。"
        : message === "查询处理中断，请重新提交；未完成的查询额度已释放"
          ? "查询处理中断，请重新提交；预占红票已释放。"
          : message,
    );
  }
}
function stored(key: string) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}
let sessionToken = readStatsTabSession();
// Only the dedicated CF origin may restore a token from this tab. QMuse remains memory-only.
export function hasStatsToken() {
  return Boolean(sessionToken);
}
export function setStatsToken(token: string) {
  sessionToken = token;
  writeStatsTabSession(token);
  try {
    localStorage.removeItem(SESSION);
    if (token) localStorage.setItem("wt-account-known-v1", "1");
  } catch {
    /* The in-memory session remains usable if storage is denied. */
  }
}
export function notifyStatsAccountLogin() {
  localStorage.setItem("wt-account-change-v1", "login:" + crypto.randomUUID());
}
export function forgetStatsAccount() {
  sessionToken = "";
  writeStatsTabSession("");
  localStorage.removeItem(SESSION);
  localStorage.removeItem("wt-account-known-v1");
  localStorage.setItem("wt-account-change-v1", crypto.randomUUID());
}
// Retire legacy authentication state instead of migrating it into the current flow.
try {
  if (stored(SESSION)) {
    localStorage.setItem("wt-account-known-v1", "1");
    localStorage.removeItem(SESSION);
  }
} catch {
  /* Storage may be disabled. */
}
export function statsHeaders() {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-WT-Device": stored(DEVICE),
    ...(sessionToken ? { Authorization: "Bearer " + sessionToken } : {}),
  };
}
export async function statsRequest<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const requestToken = sessionToken;
  const previewBilling =
    import.meta.env.VITE_WT_GOLD_PREVIEW === "1" &&
    /^(?:session|config|status|players|queries|reports|valuations|owned-imports|account\/game-binding|account\/game-garage|valuation-leaderboard)(?:[/?]|$)/.test(
      path,
    );
  const response = await fetch(
    settings.apiBaseUrl + "/" + (previewBilling ? "gold-preview/" : "") + path,
    {
      method: body === undefined ? "GET" : "POST",
      headers: statsHeaders(),
      credentials: path.startsWith("auth/") ? "include" : "omit",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(60000)])
        : AbortSignal.timeout(60000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      path !== "session" &&
      path !== "auth/resume" &&
      data?.code === "LOGIN_EXPIRED" &&
      sessionToken === requestToken
    ) {
      setStatsToken("");
      window.dispatchEvent(new Event("wt-account-expired"));
    }
    throw new StatsError(data?.message || "战绩服务暂时无法访问", data?.code || "REQUEST_FAILED");
  }
  if (
    path === "session" &&
    data &&
    (!data.user || typeof data.user.id !== "string" || !data.user.id)
  )
    data.user = null;
  // Scores are calculated and versioned by the service, then cached with the profile.
  return data as T;
}
export const statsModeNames: Record<string, string> = {
  ab: "街机战斗",
  rb: "历史战斗",
  sb: "全真战斗",
};
export const statsCategoryNames: Record<string, string> = {
  ground: "陆军",
  aviation: "空军",
  helicopters: "直升机",
  ships: "远洋海军",
  boats: "近岸海军",
};
export const statsNumber = (value: number | null | undefined) =>
  value == null ? "—" : value.toLocaleString(getLocale());
/** Group by 万, retaining the exact integer rather than rounding income. */
export const statsSilver = (value: number | null | undefined) =>
  value == null || !Number.isSafeInteger(value)
    ? "—"
    : getLocale() !== "zh-CN"
      ? BigInt(value).toLocaleString(getLocale())
      : BigInt(value)
          .toString()
          .replace(/\B(?=(\d{4})+(?!\d))/g, ",");
export const statsSilverIcon = reportAssets.silverLionsIcon;
export const statsGoldenEaglesIcon = reportAssets.goldenEaglesIcon;
export const statsRatio = (value: Ratio | undefined) =>
  typeof value === "number" ? value.toFixed(2) : value === "∞" ? "∞" : "—";
export const statsDate = (value: string) =>
  new Date(value).toLocaleString(getLocale(), { hour12: false, timeZone: "Asia/Shanghai" });
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export async function loginChallenge() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return {
    verifier,
    challenge: base64url(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
    ),
    state: base64url(crypto.getRandomValues(new Uint8Array(24))),
  };
}
export type StatsUser = NonNullable<StatsSession["user"]>;
export type StatsLogin = { token: string; user: StatsUser };
export const statsAccountHint = () => Boolean(stored("wt-account-known-v1"));

export async function ensureStatsDevice(signal?: AbortSignal, replace = false) {
  if (!replace && stored(DEVICE)) return;
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 40;
  const context = canvas.getContext("2d");
  if (context) {
    context.font = "18px sans-serif";
    context.fillText("War Thunder 0123456789", 4, 25);
  }
  const material = [
    navigator.userAgent,
    navigator.language,
    navigator.hardwareConcurrency,
    Math.max(screen.width, screen.height),
    Math.min(screen.width, screen.height),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    canvas.toDataURL(),
  ].join("|");
  const fingerprint = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material))),
  )
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
  const result = await statsRequest<{ ticket: string }>("device", { fingerprint }, signal);
  signal?.throwIfAborted();
  localStorage.setItem(DEVICE, result.ticket);
}
export async function resumeStatsIdentity(signal?: AbortSignal): Promise<StatsLogin | null> {
  if (!statsAccountHint()) return null;
  const bounded = AbortSignal.timeout(12000);
  const requestSignal = signal ? AbortSignal.any([signal, bounded]) : bounded;
  await ensureStatsDevice(requestSignal);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await statsRequest<StatsLogin>("auth/resume", {}, requestSignal);
      requestSignal.throwIfAborted();
      if (
        typeof result?.token !== "string" ||
        !result.token ||
        typeof result.user?.id !== "string" ||
        !result.user.id
      )
        throw Error("账号服务返回的登录信息不完整，请重试。");
      return result;
    } catch (error) {
      if (error instanceof StatsError && ["LOGIN_REQUIRED", "LOGIN_EXPIRED"].includes(error.code))
        return null;
      if (!(error instanceof StatsError && error.code === "INVALID_TICKET" && attempt === 0))
        throw error;
      await ensureStatsDevice(requestSignal, true);
    }
  }
  return null;
}
export async function readStatsSession(signal?: AbortSignal) {
  await ensureStatsDevice(signal);
  try {
    return await statsRequest<StatsSession>("session", undefined, signal);
  } catch (error) {
    if (error instanceof StatsError && error.code === "LOGIN_EXPIRED") {
      signal?.throwIfAborted();
      setStatsToken("");
      return statsRequest<StatsSession>("session", undefined, signal);
    }
    if (error instanceof StatsError && error.code === "INVALID_TICKET") {
      await ensureStatsDevice(signal, true);
      return statsRequest<StatsSession>("session", undefined, signal);
    }
    throw error;
  }
}
export async function prepareStatsDevice(signal?: AbortSignal) {
  if (!hasStatsToken()) {
    const restored = await resumeStatsIdentity(signal).catch((failure: unknown) => {
      if (signal?.aborted) throw failure;
      return null;
    });
    signal?.throwIfAborted();
    if (restored && !hasStatsToken()) setStatsToken(restored.token);
  }
  return readStatsSession(signal);
}
export async function reportImage(kind: string, key: string, signal: AbortSignal) {
  let sources: string[] = [];
  let expected: { bytes: number; sha256: string } | undefined;
  if (kind === "background" || kind === "flag") {
    const { default: staticAssets } = await import("../data/player-report-static-assets.json");
    const entries = staticAssets.assets[kind] as Record<
      string,
      { url: string; fallbackUrl: string; bytes: number; sha256: string }
    >;
    const entry = entries[key];
    if (entry) {
      sources = [entry.url, entry.fallbackUrl];
      expected = entry;
    }
  } else if (kind === "vehicle" && /^[a-zA-Z0-9_-]+$/.test(key)) {
    sources = [
      "https://static.encyclopedia.warthunder.com/images/" + encodeURIComponent(key) + ".png",
    ];
  } else if (kind === "avatar-frame") {
    const { playerAvatarFrame } = await import("./player-avatar-frame");
    const frame = playerAvatarFrame(key);
    if (frame) {
      sources = [frame.url];
      expected = frame;
    }
  } else if (kind === "avatar" && /^cardicon_[A-Za-z0-9_]{1,100}$/.test(key)) {
    sources = [reportAssets.avatarBase + key + ".png"];
  } else if (kind === "logo" && key === "wt") {
    const logo = branding.assets.find((asset) => asset.id === "logo");
    if (logo) sources = [logo.source];
  } else if (kind === "currency" && key === "sl") {
    sources = [reportAssets.silverLionsIcon];
  }
  // Browser-only image reads. Never attach account credentials or fall back to NAS.
  for (const source of sources) {
    try {
      const response = await fetch(source, {
        cache: "force-cache",
        credentials: "omit",
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      });
      if (!response.ok) throw new Error("图片读取失败");
      let blob = await response.blob();
      if (expected) {
        const bytes = await blob.arrayBuffer();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
          .map((value) => value.toString(16).padStart(2, "0"))
          .join("");
        if (bytes.byteLength !== expected.bytes || hash !== expected.sha256)
          throw new Error("图片素材校验失败");
      }
      if (kind === "currency" && blob.type.includes("svg")) {
        // Preserve the original game's vector geometry; rasterize above export size.
        const svg = new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
        if (svg.documentElement.localName !== "svg" || svg.querySelector("parsererror"))
          throw new Error("银狮图标格式异常");
        svg.documentElement.setAttribute("width", "256");
        svg.documentElement.setAttribute("height", "256");
        blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
      }
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  throw new Error("战报图片读取失败，请稍后再保存。");
}

// These target-specific ratios already pair the correct carrier deaths on the server.
export const statsBranchKd = (branch: Branch): Ratio =>
  branch.id === "ground" ? branch.groundKd : branch.id === "air" ? branch.airKd : branch.navalKd;
export const statsBranchTarget = (id: string) =>
  id === "ground" ? "对地" : id === "air" ? "对空" : "对海";

export const statsArmyIcon = (base: string, branch: string) =>
  base +
  (branch === "ground" ? "army_tank" : branch === "air" ? "army_fighter" : "army_destroyer") +
  ".svg";

export const statsReportScopeLabel = (payload: ReportPayload) =>
  (payload.scope?.countryLabel || "全部国家") +
  " · " +
  (payload.scope?.categoryLabel || "全部兵种");

const LAST_NICKNAME = "wt-stats-last-nickname-v1";
export const lastStatsNickname = () => stored(LAST_NICKNAME).slice(0, 64);
export function rememberStatsNickname(value: string) {
  try {
    localStorage.setItem(LAST_NICKNAME, value.trim().slice(0, 64));
  } catch {
    /* Query remains available when local storage is disabled. */
  }
}

const QUERY_HISTORY = "wt-stats-query-history-v1";
export function statsQueryHistory(): PlayerProfile[] {
  try {
    const value = JSON.parse(stored(QUERY_HISTORY) || "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (p): p is PlayerProfile =>
              p &&
              typeof p.uid === "string" &&
              typeof p.nickname === "string" &&
              p.contentSafetyVersion === "content-safety-v3" &&
              typeof p.fetchedAt === "string" &&
              typeof p.snapshotId === "string" &&
              Array.isArray(p.modes) &&
              Array.isArray(p.countries) &&
              Array.isArray(p.vehicles),
          )
          .slice(0, 16)
      : [];
  } catch {
    return [];
  }
}
export function rememberStatsProfile(profile: PlayerProfile): PlayerProfile[] {
  const items = [profile, ...statsQueryHistory().filter((p) => p.uid !== profile.uid)].slice(0, 16);
  // Bound this independent cache; quota failures never evict other user state.
  while (items.length) {
    try {
      const body = JSON.stringify(items);
      if (body.length > 2_000_000) {
        items.pop();
        continue;
      }
      localStorage.setItem(QUERY_HISTORY, body);
      return items;
    } catch {
      items.pop();
    }
  }
  return statsQueryHistory();
}
export function clearStatsQueryHistory() {
  try {
    localStorage.removeItem(QUERY_HISTORY);
  } catch {
    /* Storage may be unavailable. */
  }
  return statsQueryHistory();
}

/** Presentation only; charging and reservations are always server-owned. */
export function statsAvailableRequests(
  session: StatsSession,
  kind: "query" | "report" | "valuation",
): number | null {
  if (session.gold?.enabled && session.role !== "superadmin") {
    const credits = session.credits;
    if (!credits?.enabled) return 0;
    if (credits.total === null) return null;
    const cost = credits.costs[kind];
    return cost > 0 ? Math.floor(Math.max(0, credits.remaining ?? 0) / cost) : 0;
  }
  const limit =
    session.limits[
      kind === "query" ? "queryLimit" : kind === "report" ? "reportLimit" : "valuationLimit"
    ];
  if (limit == null) return null;
  const free = Math.max(0, limit - (session[kind]?.used || 0) - (session[kind]?.reserved || 0));
  const extra = session.credits;
  if (!extra?.enabled) return free;
  if (extra.total === null) return null;
  const cost = extra.costs?.[kind];
  return free + (cost > 0 ? Math.floor(Math.max(0, extra.remaining || 0) / cost) : 0);
}

export function statsGoldBalanceLabel(session: StatsSession | null): string {
  const credits = session?.credits;
  if (!credits) return "—";
  if (!credits.enabled) return "0";
  return credits.total === null ? "不限" : `${(credits.remaining ?? 0).toLocaleString("zh-CN")}`;
}
