import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buyingComparison,
  buyingDetailLimit,
  buyingSections,
  latestBuyingSnapshotDays,
  rankVehicles,
} from "../src/buying-board-model.ts";
import { compactResearchPoints } from "../src/research-number-format.ts";

test("snapshot tabs keep the latest published run for each Shanghai date", () => {
  const items = [
    { id: "latest", game_version: "eagles-shadow", as_of: "2026-11-22T01:00:00Z" },
    { id: "same-day", game_version: "other-version", as_of: "2026-11-21T23:45:00Z" },
    { id: "previous-day", game_version: "eagles-shadow", as_of: "2026-11-21T15:59:00Z" },
    { id: "invalid", game_version: "eagles-shadow", as_of: "" },
  ];
  assert.deepEqual(latestBuyingSnapshotDays(items), [
    { ...items[0], date: "2026/11/22" },
    { ...items[2], date: "2026/11/21" },
  ]);
  assert.deepEqual(latestBuyingSnapshotDays(), []);
});

test("buying overview uses the configured board order, metric, and count", () => {
  const section = {
    id: "history-win-rate",
    title: "历史胜率",
    metric: "winRate",
    mode: "rb",
    homeLimit: 2,
  };
  assert.deepEqual(buyingSections([section, section, { ...section, id: "other", homeLimit: 99 }]), [
    section,
  ]);
  assert.deepEqual(buyingSections([]), []);
  assert.equal(buyingSections(undefined)[0].homeLimit, 5);
  const vehicles = [45, 57, 51].map((value, index) => ({
    id: `vehicle-${index}`,
    modes: { rb: { winRate: { value, battles: 1000, players: 100 } } },
  }));
  assert.deepEqual(
    rankVehicles(vehicles, section.mode, section.metric, section.homeLimit).map(({ id }) => id),
    ["vehicle-1", "vehicle-2"],
  );
  assert.equal(buyingDetailLimit, 50);
});

test("English research points use K while Chinese preserves 万", () => {
  assert.equal(compactResearchPoints(400_000, "en"), "400K");
  assert.equal(compactResearchPoints(17_500, "en-GB"), "17.5K");
  assert.equal(compactResearchPoints(1_250_000, "en"), "1,250K");
  assert.equal(compactResearchPoints(950, "en"), "950");
  assert.equal(compactResearchPoints(400_000, "zh-CN"), "40万");
  assert.equal(compactResearchPoints(-1, "en"), "—");
});

test("comparison excludes the main metric and distinguishes zero from missing samples", () => {
  const row = {
    owners: 37,
    modes: {
      ab: { winRate: { value: 49.3 } },
      rb: { winRate: null, killsPerBattle: { value: 0 } },
    },
  };
  assert.deepEqual(buyingComparison(row, "rb", "owners"), [
    { metric: "winRate", value: null },
    { metric: "killsPerBattle", value: 0 },
    { metric: "medianEfficiency", value: null },
  ]);
  assert.deepEqual(buyingComparison(row, "ab", "medianEfficiency"), [
    { metric: "owners", value: 37 },
    { metric: "winRate", value: 49.3 },
    { metric: "killsPerBattle", value: null },
  ]);
});
