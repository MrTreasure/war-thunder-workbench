import { battleRating } from "../src/battle-rating.ts";
import assert from "node:assert/strict";
import { playerBRAnalysis, heatLevel } from "../src/player-br-analysis.ts";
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
assert.equal(result.cells[0].br, 10);
assert.equal(result.cells[0].brEnd, 10.7);
assert.equal(result.cells[0].kills, 30);
assert.equal(result.cells[0].deaths, 20);
assert.equal(result.unmatched, 2);
assert.deepEqual(playerBRAnalysis(records, "rb", "all").brs, [10, 12]);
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
assert.equal(battleRating(0), 1);
assert.equal(battleRating(9), 4);
assert.equal(battleRating(24), 9);
assert.equal(battleRating(38), 13.7);
assert.equal(battleRating(null), null);
assert.equal(battleRating(undefined), null);
assert.equal(battleRating(-1), null);
assert.equal(battleRating(Infinity), null);
const displayed = playerBRAnalysis(
  [row("first", {}, battleRating(9), "sweden"), row("second", {}, battleRating(9), "sweden")],
  "rb",
  "ground",
);
assert.deepEqual(displayed.brs, [4]);
assert.equal(displayed.cells[0].vehicles.length, 2);
const interval = playerBRAnalysis(
  [
    row("low", { battles: 10, wins: 8, knownKills: 20, deaths: 5 }, 4, "sweden"),
    row("middle", { battles: 20, wins: 10, knownKills: 30, deaths: 10 }, 4.3, "sweden"),
    row("high", { battles: 30, wins: 12, knownKills: 40, deaths: 20 }, 4.7, "sweden"),
    row("next", { battles: 40, wins: 20, knownKills: 50, deaths: 25 }, 5, "sweden"),
  ],
  "rb",
  "ground",
);
assert.deepEqual(interval.brs, [4, 5]);
const band = interval.cells.find((c) => c.br === 4);
assert.equal(band.brEnd, 4.7);
assert.equal(band.vehicles.length, 3);
assert.equal(band.winRate, 50);
assert.equal(band.kills, 90);
assert.equal(band.deaths, 35);
assert.equal(band.kd, 90 / 35);
assert.equal(interval.cells.find((c) => c.br === 5).vehicles.length, 1);
assert.equal(playerBRAnalysis([row("invalid", {}, 4.8)], "rb", "ground").unmatched, 1);
console.log(
  "BR intervals passed: shared rating conversion, inclusive 0/.3/.7 boundaries, one interval per vehicle, weighted ratios, independent counter coverage and country/mode isolation.",
);

const { playerVehicleAverages } = await import("../src/player-vehicle-averages.ts");
const averageSample = { battles: 10, knownKills: 25, partialKills: false };
assert.deepEqual(playerVehicleAverages(averageSample, 12000), {
  killsPerBattle: 2.5,
  researchPerBattle: 1200,
});
assert.deepEqual(playerVehicleAverages({ ...averageSample, battles: 0 }, 12000), {
  killsPerBattle: null,
  researchPerBattle: null,
});
assert.deepEqual(playerVehicleAverages({ ...averageSample, knownKills: 0 }, 0), {
  killsPerBattle: 0,
  researchPerBattle: 0,
});
assert.deepEqual(playerVehicleAverages({ ...averageSample, partialKills: true }, null), {
  killsPerBattle: null,
  researchPerBattle: null,
});
assert.equal(
  playerVehicleAverages({ ...averageSample, battles: null }, 12000).researchPerBattle,
  null,
);
console.log(
  "Vehicle per-battle metrics passed: matched battle denominator, zero records, incomplete kills and unknown RP.",
);

assert.equal(
  playerVehicleAverages(averageSample, 12000, 12).researchPerBattle,
  1000,
  "RP uses the battle count from the same source record",
);
