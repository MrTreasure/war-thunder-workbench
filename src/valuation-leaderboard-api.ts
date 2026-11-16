import { t, getLocale } from "./i18n/core";
import { statsRequest } from "./player-stats-api";
import type { VehicleTileUnit } from "./VehicleTile";
export type InventoryGroup = "gold" | "pack" | "gjn" | "special";
export const inventoryGroups: Record<InventoryGroup, string> = {
  gold: "金鹰载具",
  pack: "礼包载具",
  gjn: "GJN",
  special: "特殊载具",
};
export type NicknameMode = "masked" | "full";
export type ValuationPublication = {
  schemaVersion: 1;
  id: string;
  nickname: string;
  nicknameMode: NicknameMode;
  scoreCents: number;
  normalCount: number;
  calculatedAt: string;
  fetchedAt: string;
  counts: Record<InventoryGroup, number>;
  vehicles?: (VehicleTileUnit & { group: InventoryGroup; country?: string; category?: string })[];
};
export type RankedValuation = { rank: number; publication: ValuationPublication };
export type ValuationBoard = { items: RankedValuation[]; hasMore: boolean; nextOffset: number };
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
  const n = BigInt(cents);
  return `${(n / 100n).toLocaleString(getLocale())}${n % 100n ? `${new Intl.NumberFormat(getLocale()).formatToParts(1.1).find((part) => part.type === "decimal")?.value || "."}${String(n % 100n).padStart(2, "0")}` : ""}`;
}
export async function readValuationBoard(offset: number, signal: AbortSignal) {
  const data = await statsRequest<ValuationBoard>(
    `valuation-leaderboard/board?offset=${offset}`,
    undefined,
    signal,
  );
  if (
    !Array.isArray(data.items) ||
    data.items.length > 20 ||
    typeof data.hasMore !== "boolean" ||
    data.nextOffset !== offset + data.items.length ||
    data.items.some((r, i) => r.rank !== offset + i + 1 || !isValuationPublication(r.publication))
  )
    throw Error(t("排行榜资料不完整，请重试。"));
  return data;
}
export async function readValuationPublication(id: string, signal: AbortSignal) {
  if (!publicationID.test(id)) throw Error(t("榜单资料编号无效。"));
  const data = await statsRequest<unknown>(
    `valuation-leaderboard/entries/${id}`,
    undefined,
    signal,
  );
  if (!isValuationPublication(data) || data.id !== id || !Array.isArray(data.vehicles))
    throw Error(t("榜单资料暂不可用，请重试。"));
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
    throw Error(t("个人排行资料不完整，请重试。"));
  return data;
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
  if (!isValuationPublication(publication)) throw Error(t("公开估值资料无效，请重试。"));
  return statsRequest<{ entry: RankedValuation }>(
    "valuation-leaderboard/entry",
    { publicationId: publication.id },
    signal,
  );
}
