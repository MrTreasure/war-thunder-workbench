export const valuationPageSize = 20;
const maxBoardPage = Math.floor(10_000 / valuationPageSize) + 1;

type ValuationBoardPage = {
  total?: number;
  nextOffset: number;
  hasMore: boolean;
  items: readonly unknown[];
};

function exactTotal({ total, nextOffset, hasMore, items }: ValuationBoardPage) {
  return total ?? (!hasMore && (items.length > 0 || nextOffset === 0) ? nextOffset : null);
}

export function valuationBoardPagination(board: ValuationBoardPage, fallbackTotal: number | null = null) {
  const { nextOffset, hasMore, items } = board;
  const compatibleFallback = fallbackTotal !== null && (hasMore
    ? fallbackTotal > nextOffset
    : !items.length && fallbackTotal <= nextOffset);
  const totalPlayers = exactTotal(board) ?? (compatibleFallback ? fallbackTotal : null);
  const reachablePlayers = totalPlayers ?? (nextOffset + Number(hasMore));
  const pageCount = Math.min(maxBoardPage, Math.ceil(reachablePlayers / valuationPageSize));
  return { totalPlayers, pageCount };
}

export function valuationPageNumbers(currentPage: number, pageCount: number) {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1);
  const page = Math.min(Math.max(currentPage, 1), pageCount);
  const start = Math.min(Math.max(page - 1, 1), pageCount - 2);
  const visible = new Set([1, start, start + 1, start + 2, pageCount]);
  const numbers: (number | `gap-${number}`)[] = [];
  let previous = 0;
  for (const number of visible) {
    if (number === previous + 2) numbers.push(previous + 1);
    if (number > previous + 2) numbers.push(`gap-${previous}`);
    numbers.push(number);
    previous = number;
  }
  return numbers;
}

export function parseValuationPreviewTotal(value: unknown) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const total = Number(value);
  return Number.isSafeInteger(total) ? total : null;
}

export function valuationRankChange(rank: number, previousRank: unknown) {
  return typeof previousRank === "number" && Number.isSafeInteger(previousRank) && previousRank > 0
    ? previousRank - rank
    : 0;
}

export function valuationBoardSearch(search: Record<string, unknown>): { page?: number } {
  const { page } = search;
  return {
    page:
      typeof page === "number" &&
      Number.isInteger(page) &&
      page > 1 &&
      page <= maxBoardPage
        ? page
        : undefined,
  };
}
