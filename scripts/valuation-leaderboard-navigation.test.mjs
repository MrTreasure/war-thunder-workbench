import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseValuationPreviewTotal,
  valuationBoardPagination,
  valuationBoardSearch,
  valuationPageNumbers,
  valuationRankChange,
} from "../src/valuation-leaderboard-navigation.ts";

test("numbered pages reflect the exact total and never exceed the API offset limit", () => {
  for (const [total, pages] of [[0, 0], [1, 1], [20, 1], [21, 2], [100, 5], [101, 6], [578, 29], [10_100, 501]]) {
    const count = Math.min(total, 20);
    assert.deepEqual(
      valuationBoardPagination({ total, items: Array(count), nextOffset: count, hasMore: total > count }),
      { totalPlayers: total, pageCount: pages },
    );
  }
  assert.deepEqual(valuationBoardPagination({ total: 578, items: Array(18), nextOffset: 578, hasMore: false }), {
    totalPlayers: 578,
    pageCount: 29,
  });
  assert.deepEqual(valuationBoardPagination({ total: 21, items: [], nextOffset: 80, hasMore: false }), {
    totalPlayers: 21,
    pageCount: 2,
  });
  assert.deepEqual(valuationBoardSearch({ page: 3 }), { page: 3 });
  assert.deepEqual(valuationBoardSearch({ page: 29 }), { page: 29 });
  assert.deepEqual(valuationBoardSearch({ page: 501 }), { page: 501 });
  assert.deepEqual(valuationBoardSearch({ page: 502 }), { page: undefined });
});

test("compact pagination follows the current page without hiding its neighbors", () => {
  assert.deepEqual(valuationPageNumbers(1, 0), []);
  assert.deepEqual(valuationPageNumbers(2, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(valuationPageNumbers(1, 10), [1, 2, 3, "gap-3", 10]);
  assert.deepEqual(valuationPageNumbers(1, 29), [1, 2, 3, "gap-3", 29]);
  assert.deepEqual(valuationPageNumbers(2, 29), [1, 2, 3, "gap-3", 29]);
  assert.deepEqual(valuationPageNumbers(3, 29), [1, 2, 3, 4, "gap-4", 29]);
  assert.deepEqual(valuationPageNumbers(16, 29), [1, "gap-1", 15, 16, 17, "gap-17", 29]);
  assert.deepEqual(valuationPageNumbers(28, 29), [1, "gap-1", 27, 28, 29]);
  assert.deepEqual(valuationPageNumbers(29, 29), [1, "gap-1", 27, 28, 29]);
  assert.deepEqual(valuationPageNumbers(4, 8), [1, 2, 3, 4, 5, "gap-5", 8]);
  for (let page = 1; page <= 29; page += 1) {
    const numbers = valuationPageNumbers(page, 29);
    assert.equal(numbers[0], 1);
    assert.equal(numbers.at(-1), 29);
    assert.ok(numbers.includes(page));
    if (page > 1) assert.ok(numbers.includes(page - 1));
    if (page < 29) assert.ok(numbers.includes(page + 1));
    assert.ok(numbers.length <= 7);
  }
});
test("older board responses never present a partial page count as the total", () => {
  assert.deepEqual(valuationBoardPagination({ items: Array(20), hasMore: true, nextOffset: 20 }), {
    totalPlayers: null,
    pageCount: 2,
  });
  assert.deepEqual(valuationBoardPagination({ items: Array(3), hasMore: false, nextOffset: 43 }), {
    totalPlayers: 43,
    pageCount: 3,
  });
  assert.deepEqual(valuationBoardPagination({ items: [], hasMore: false, nextOffset: 80 }), {
    totalPlayers: null,
    pageCount: 4,
  });
});

test("preview shows all available numbered pages when the live API still omits total", () => {
  const firstPage = { items: Array(20), hasMore: true, nextOffset: 20 };
  assert.deepEqual(valuationBoardPagination(firstPage, parseValuationPreviewTotal("578")), {
    totalPlayers: 578,
    pageCount: 29,
  });
  assert.equal(valuationBoardPagination({ ...firstPage, total: 80 }, 578).totalPlayers, 80);
  assert.equal(valuationBoardPagination(firstPage, 20).totalPlayers, null);
  assert.deepEqual(valuationBoardPagination({ items: [], hasMore: false, nextOffset: 80 }, 37), {
    totalPlayers: 37,
    pageCount: 2,
  });
  for (const value of [null, undefined, "", "-5", "3.5", "1e3", "9007199254740992"]) {
    assert.equal(parseValuationPreviewTotal(value), null);
  }
});

test("rank changes use place differences and ignore first, unchanged or invalid comparisons", () => {
  assert.equal(valuationRankChange(12, 15), 3);
  assert.equal(valuationRankChange(12, 10), -2);
  for (const previous of [12, null, undefined, 0, -1, 13.5, "15"]) {
    assert.equal(valuationRankChange(12, previous), 0);
  }
});
