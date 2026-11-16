import assert from "node:assert/strict";
import { playerBRAnalysis, heatLevel, playerStrengths } from "../src/player-br-analysis.ts";
const row = (id, overrides = {}, br = 10.3, country = "china") => ({
  country,
  br,
  vehicle: {
    id,
    name: id,
    mode: "rb",
    category: "ground",
    battles: 10,
    wins: 8,
    knownKills: 20,
    deaths: 5,
    kd: 4,
    partialKills: false,
    ...overrides,
  },
});
const records = [
  row("one"),
  row("two", { battles: 90, wins: 27, knownKills: 10, deaths: 15, kd: 2 / 3 }),
  row("one"),
  row("ab", { mode: "ab" }),
  row("air", { category: "aviation" }, 12.7),
  row("unknown", {}, null),
  row("unknown-country", {}, 4, ""),
];
const result = playerBRAnalysis(records, "rb", "ground");
assert.equal(result.cells.length, 1);
assert.equal(result.cells[0].vehicles.length, 2);
assert.equal(result.cells[0].winRate, 35);
assert.equal(result.cells[0].kd, 1.5);
assert.equal(result.cells[0].battles, 100);
assert.equal(result.cells[0].kills, 30);
assert.equal(result.cells[0].deaths, 20);
assert.equal(result.unmatched, 2);
assert.deepEqual(playerBRAnalysis(records, "rb", "all").brs, [10.3, 12.7]);
assert.equal(
  playerBRAnalysis([row("country", {}, 10.3, "usa"), row("other")], "rb", "all").cells.length,
  2,
);
const unknown = playerBRAnalysis(
  [row("x", { wins: null, knownKills: null, deaths: null })],
  "rb",
  "all",
).cells[0];
assert.equal(unknown.winRate, null);
assert.equal(unknown.kd, null);
assert.equal(unknown.kills, null);
assert.equal(unknown.deaths, null);
const independent = playerBRAnalysis(
  [row("kills", { deaths: null }), row("deaths", { knownKills: null, deaths: 0 })],
  "rb",
  "all",
).cells[0];
assert.equal(independent.kills, 20);
assert.equal(independent.deaths, 0);
assert.equal(independent.kd, null);
assert.equal(independent.killsVehicles, 1);
assert.equal(independent.deathsVehicles, 1);
assert.equal(playerBRAnalysis([row("x", { deaths: 0 })], "rb", "all").cells[0].kd, "∞");
assert.equal(
  playerBRAnalysis([row("x", { deaths: 0, knownKills: 0 })], "rb", "all").cells[0].kd,
  null,
);
assert.equal(playerBRAnalysis([row("x", { partialKills: true })], "rb", "all").cells[0].kd, null);
assert.equal(playerBRAnalysis([row("x", { wins: 11 })], "rb", "all").cells[0].winRate, null);
assert.equal(heatLevel(null, "kd"), null);
assert.equal(heatLevel("∞", "kd"), 6);
assert.equal(heatLevel(50, "winRate"), 3);
assert.equal(heatLevel(0, "winRate"), 0);
assert.equal(heatLevel(100, "kills", 100), 6);
assert.equal(heatLevel(100, "deaths", 100), 0);
assert.equal(heatLevel(0, "deaths", 100), 6);
assert.equal(heatLevel(null, "kills", 0), null);
const strengths = [
  row("main", { battles: 100, wins: 70, knownKills: 10, deaths: 2 }),
  row("weak", { battles: 100, wins: 20, knownKills: 3, deaths: 4 }),
  row("other", { battles: 20, wins: 16, knownKills: 4, deaths: 2 }),
  row("excluded", { battles: 1, wins: 1 }),
];
const comparison = playerStrengths(strengths, "rb", "ground", "all", 10, "winRate");
assert.equal(comparison.usageBoundary, 100);
assert.equal(comparison.reference, (106 / 220) * 100);
assert.deepEqual(
  comparison.points.map((p) => p.band),
  ["main", "weak", "other"],
);
assert.equal(comparison.excluded, 1);
assert.equal(playerStrengths(strengths, "ab", "all", "all", 0, "kd").points.length, 0);
assert.equal(playerStrengths(strengths, "rb", "aviation", "all", 0, "kd").points.length, 0);
assert.equal(playerStrengths(strengths, "rb", "all", "usa", 0, "kd").points.length, 0);
assert.equal(
  playerStrengths([...strengths, strengths[0]], "rb", "all", "all", 50, "kd").points.length,
  2,
);
const infinity = playerStrengths([row("inf", { deaths: 0 })], "rb", "all", "all", 0, "kd");
assert.equal(infinity.reference, "∞");
assert.equal(infinity.points[0].y, -0.12);
const mixedInfinity = playerStrengths(
  [
    row("zero-deaths", { knownKills: 1000, deaths: 0 }),
    row("finite", { knownKills: 1, deaths: 1 }),
  ],
  "rb",
  "all",
  "all",
  0,
  "kd",
);
assert(
  mixedInfinity.yMaximum >= mixedInfinity.reference,
  "Reference line must stay inside finite chart bounds",
);
assert.equal(
  playerStrengths([row("partial", { partialKills: true })], "rb", "all", "all", 0, "kd").points
    .length,
  0,
);
assert(comparison.points.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
console.log(
  "Player analysis passed: weighted ratios, independent kill/death coverage, count colors, personal comparison bands, sample filters, modes, countries, duplicates and infinity coordinates.",
);
