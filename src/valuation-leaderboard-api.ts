import { getLocale } from "./i18n/core";
import { statsRequest } from "./player-stats-api";
import type { VehicleTileUnit } from "./VehicleTile";
import { parseValuationPreviewTotal, valuationPageSize } from "./valuation-leaderboard-navigation";

export const isValuationBoardPreview = import.meta.env.VITE_WT_CATALOG_SOURCE === "preview";
export const valuationBoardPreviewTotal = isValuationBoardPreview
  ? parseValuationPreviewTotal(import.meta.env.VITE_WT_VALUATION_PREVIEW_TOTAL)
  : null;
export type InventoryGroup = "gold" | "pack" | "gjn" | "special";
export const inventoryGroups: Record<InventoryGroup, string> = {
  gold: "金鹰载具",
  pack: "礼包载具",
  gjn: "GJN",
  special: "特殊载具",
};
export type NicknameMode = "masked" | "full";
type PublicationVehicle = VehicleTileUnit & {
  group: InventoryGroup;
  country?: string | null;
  category?: string | null;
};
export type ValuationPublication = {
  schemaVersion: 1;
  id: string;
  nickname: string;
  nicknameMode: NicknameMode;
  avatarKey?: string;
  avatarFrameKey?: string;
  scoreCents: number;
  normalCount: number;
  calculatedAt: string;
  fetchedAt: string;
  counts: Record<InventoryGroup, number>;
  vehicles?: PublicationVehicle[];
};
export type RankedValuation = { rank: number; publication: ValuationPublication };
export type ValuationBoard = {
  items: RankedValuation[];
  hasMore: boolean;
  nextOffset: number;
  total?: number;
};
const publicationID = /^vpub_[A-Za-z0-9_-]{20}$/;
export function isValuationPublication(value: unknown): value is ValuationPublication {
  if (!value || typeof value !== "object") return false;
  const p = value as ValuationPublication;
  return (
    p.schemaVersion === 1 &&
    typeof p.id === "string" &&
    publicationID.test(p.id) &&
    typeof p.nickname === "string" &&
    ["masked", "full"].includes(p.nicknameMode) &&
    Number.isSafeInteger(p.scoreCents) &&
    p.scoreCents >= 0 &&
    Number.isSafeInteger(p.normalCount) &&
    p.normalCount >= 0 &&
    !!p.counts &&
    Object.keys(inventoryGroups).every(
      (k) =>
        Number.isSafeInteger(p.counts[k as InventoryGroup]) && p.counts[k as InventoryGroup] >= 0,
    ) &&
    (p.vehicles === undefined ||
      (Array.isArray(p.vehicles) &&
        p.vehicles.every(
          (v) =>
            !!v && typeof v.id === "string" && !!v.id && Object.hasOwn(inventoryGroups, v.group),
        )))
  );
}
export function valuationBoardAmount(cents: number) {
  if (!Number.isSafeInteger(cents) || cents < 0) return "—";
  return (BigInt(cents) / 100n).toLocaleString(getLocale());
}
export function valuationBoardAvatar(publication: ValuationPublication) {
  const { avatarKey } = publication;
  return typeof avatarKey === "string" && /^cardicon_[A-Za-z0-9_]{1,100}$/u.test(avatarKey)
    ? `https://avatars.warthunder.com/img/${avatarKey}.png`
    : null;
}
export function valuationBoardAvatarFrame(publication: ValuationPublication) {
  const { avatarFrameKey } = publication;
  return typeof avatarFrameKey === "string" && /^frame_[a-z0-9_]{1,100}$/u.test(avatarFrameKey)
    ? `https://avatars.warthunder.com/frame/${avatarFrameKey}.png`
    : null;
}
export async function readValuationBoard(offset: number, signal: AbortSignal) {
  const data = await statsRequest<ValuationBoard>(
    `valuation-leaderboard/board?offset=${offset}`,
    undefined,
    signal,
  );
  if (
    !Array.isArray(data.items) ||
    data.items.length > valuationPageSize ||
    typeof data.hasMore !== "boolean" ||
    (data.hasMore && data.items.length !== valuationPageSize) ||
    data.nextOffset !== offset + data.items.length ||
    (data.total !== undefined &&
      (!Number.isSafeInteger(data.total) ||
        data.total < 0 ||
        data.items.length !== Math.min(valuationPageSize, Math.max(data.total - offset, 0)) ||
        data.hasMore !== data.nextOffset < data.total)) ||
    data.items.some((r, i) => r.rank !== offset + i + 1 || !isValuationPublication(r.publication))
  )
    throw Error("排行榜资料不完整，请重试。");
  return data;
}

export async function readValuationPublication(id: string, signal: AbortSignal) {
  if (!publicationID.test(id)) throw Error("榜单资料编号无效。");
  const data = await statsRequest<unknown>(
    `valuation-leaderboard/entries/${id}`,
    undefined,
    signal,
  );
  if (!isValuationPublication(data) || data.id !== id || !Array.isArray(data.vehicles))
    throw Error("榜单资料暂不可用，请重试。");
  return data;
}
export async function readValuationMembership(signal: AbortSignal) {
  const data = await statsRequest<{ entry: RankedValuation | null }>(
    "valuation-leaderboard/entry",
    undefined,
    signal,
  );
  if (
    data.entry !== null &&
    (!data.entry ||
      !Number.isSafeInteger(data.entry.rank) ||
      data.entry.rank < 1 ||
      !isValuationPublication(data.entry.publication))
  )
    throw Error("个人排行资料不完整，请重试。");
  return data;
}

export async function observeValuationRank(entry: RankedValuation, signal: AbortSignal) {
  signal.throwIfAborted();
  if (isValuationBoardPreview) {
    const key = `wt-valuation-rank-preview-v1:${entry.publication.id}`;
    let previousRank: number | null = null;
    try {
      const savedRank = localStorage.getItem(key);
      localStorage.setItem(key, String(entry.rank));
      previousRank = savedRank === null ? null : Number(savedRank);
    } catch {
      return null;
    }
    return { rank: entry.rank, previousRank };
  }
  const observation = await statsRequest<{ rank: number | null; previousRank: number | null }>(
    "valuation-leaderboard/observation",
    {},
    signal,
  );
  return typeof observation.rank === "number" &&
    Number.isSafeInteger(observation.rank) &&
    observation.rank > 0
    ? { rank: observation.rank, previousRank: observation.previousRank }
    : null;
}
export async function joinValuationBoard(
  valuationId: string,
  nicknameMode: NicknameMode,
  signal: AbortSignal,
) {
  const publication = await statsRequest<unknown>(
    "valuation-leaderboard/publications",
    { valuationId, nicknameMode, consent: true },
    signal,
  );
  if (!isValuationPublication(publication)) throw Error("公开估值资料无效，请重试。");
  return statsRequest<{ entry: RankedValuation }>(
    "valuation-leaderboard/entry",
    { publicationId: publication.id },
    signal,
  );
}
