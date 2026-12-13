import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBattlefieldPressure, lookupBattlefieldPressure, shadeBattlefieldPressure } from './battlefield-pressure.mjs';
import { positionAt } from './model.mjs';

function track(player, team, points = [[1000, .525, .525]], extra = {}) {
  return { id: `u${player}`, player, team, air: false, end: null, points, ...extra };
}

function build(tracks, options = {}) {
  return buildBattlefieldPressure({
    tracks, time: 1000, map: { crop: [0, 0, 1, 1] }, widthMeters: 1000, heightMeters: 1000, duration: 5000, ...options,
  });
}

function cellIndex(grid, u, v) {
  const { col, row } = lookupBattlefieldPressure(grid, u, v);
  return row * grid.cols + col;
}

test('uses bounded per-vehicle weights and keeps both sides in overlapping cells', () => {
  const first = track(0, 1);
  const second = track(4, 2, [[1000, .625, .525]]);
  const alone = build([first]);
  const both = build([first, second]);
  const center = cellIndex(both, .525, .525);
  const near = cellIndex(both, .625, .525);
  const far = cellIndex(both, .725, .525);
  assert.equal(Math.max(...alone.team1), 1);
  assert.ok(both.team1[near] > 0 && both.team1[near] < both.team1[center]);
  assert.equal(both.team1[far], 0);
  assert.deepEqual(both.team1, alone.team1);
  assert.ok(both.team1[center] > both.team2[center] && both.team2[center] > 0);
  assert.equal(both.contested[center], both.team2[center]);
  assert.equal(both.contested[far], 0);
  assert.ok(alone.contested.every(weight => weight === 0));
  const width = 200;
  const normal = new Uint8ClampedArray(width * width * 4), reversed = new Uint8ClampedArray(normal.length);
  shadeBattlefieldPressure(both, width, width, 1, normal);
  shadeBattlefieldPressure(both, width, width, 2, reversed);
  assert.equal(normal[3], 0);
  assert.notDeepEqual(normal, reversed);
  const middle = Array.from({length:width}, (_, col) => normal[(105 * width + col) * 4 + 3]);
  assert.ok(new Set(middle.filter(Boolean)).size > 12, 'smooth opacity rather than discrete tiles');
});

test('joins adjacent same-side positions without adding vehicles to the local count', () => {
  const first = track(1, 1, [[1000, .225, .525]]);
  const second = track(2, 1, [[1000, .625, .525]]);
  const linked = build([first, second]);
  const middle = cellIndex(linked, .425, .525);
  assert.ok(linked.team1[middle] > .6);
  assert.ok(linked.team1[cellIndex(linked, .425, .575)] < linked.team1[middle]);
  const local = lookupBattlefieldPressure(linked, .425, .525, 1);
  assert.equal(local.team1Count, 0);
  assert.equal(local.nearestFriendlySlot, null);
  assert.equal(build([first, { ...second, team: 2 }]).team1[middle], 0);
  assert.equal(build([first, { ...second, end: 1000 }]).team1[middle], 0);

  const fading = build([first, track(2, 1, [[1000, .695, .525]])]);
  const fadingWeight = fading.team1[cellIndex(fading, .475, .525)];
  assert.ok(fadingWeight > 0 && fadingWeight < linked.team1[middle]);
  const distant = build([first, track(2, 1, [[1000, .775, .525]])]);
  assert.equal(distant.team1[cellIndex(distant, .475, .525)], 0);
});

test('routes a formation through nearer neighbors instead of filling a shortcut', () => {
  const grid = build([
    track(1, 1, [[1000, .225, .525]]),
    track(2, 1, [[1000, .625, .525]]),
    track(3, 1, [[1000, .425, .825]]),
  ]);
  assert.equal(grid.team1[cellIndex(grid, .425, .525)], 0);
  assert.ok(grid.team1[cellIndex(grid, .325, .675)] >= .6);
});

test('lookup exposes both local counts and selects the nearest requested ally, including slot zero', () => {
  const grid = build([track(8, 1), track(0, 1), track(12, 1, [[1000, .625, .525]]), track(255, 2)]);
  assert.deepEqual(lookupBattlefieldPressure(grid, .525, .525, 1), {
    col: 10, row: 10, team1Count: 3, team2Count: 1, nearestFriendlySlot: 0,
  });
  assert.equal(lookupBattlefieldPressure(grid, .525, .525, 2).nearestFriendlySlot, 255);
  assert.equal(lookupBattlefieldPressure(grid, .625, .525, 1).nearestFriendlySlot, 12);
  assert.equal(lookupBattlefieldPressure(grid, .525, .525, 0).nearestFriendlySlot, null);
  assert.deepEqual(lookupBattlefieldPressure(grid, .025, .025, 1), {
    col: 0, row: 0, team1Count: 0, team2Count: 0, nearestFriendlySlot: null,
  });
});

test('never advances a first sample into the past or includes air, dead or unknown tracks', () => {
  const tracks = [
    track(1, 1, [[1001, .525, .525]]),
    track(2, 1, [[1000, .525, .525]], { air: true }),
    track(3, 2, [[900, .525, .525], [1000, .525, .525]], { end: 1000 }),
    track(4, 0),
    track(5, 2, [[1000, NaN, .525]]),
    track(6, 2, [[900, .95, .525], [1100, 1.01, .525]]),
  ];
  const grid = build(tracks);
  assert.ok([grid.team1, grid.team2, grid.contested].every(layer => layer.every(weight => weight === 0)));
  assert.equal(lookupBattlefieldPressure(build(tracks, { time: 1001 }), .525, .525, 1).nearestFriendlySlot, 1);
  assert.equal(lookupBattlefieldPressure(build(tracks, { time: 999 }), .525, .525, 2).nearestFriendlySlot, 3);
});

test('interpolates short gaps but leaves long gaps and stale last samples blank', () => {
  const moving = track(9, 1, [[1000, .225, .525], [1400, .825, .525]]);
  const lookup = (candidate, time) => lookupBattlefieldPressure(build([candidate], { time, sampleIntervalMs: 150 }), .525, .525, 1);
  assert.equal(lookup(moving, 1200).nearestFriendlySlot, 9);

  const gap = track(9, 1, [[1000, .225, .525], [1700, .825, .525]]);
  assert.ok(positionAt(gap, 1350));
  assert.ok(build([gap], { time: 1000, sampleIntervalMs: 150 }).team1.some(Boolean));
  assert.ok(build([gap], { time: 1350, sampleIntervalMs: 150 }).team1.every(weight => weight === 0));
  assert.ok(build([gap], { time: 1700, sampleIntervalMs: 150 }).team1.some(Boolean));

  const stationary = track(9, 1);
  assert.equal(lookup(stationary, 1150).nearestFriendlySlot, 9);
  assert.ok(positionAt(stationary, 1151));
  assert.equal(lookup(stationary, 1151).nearestFriendlySlot, null);
});

test('recomputes independently when seeking backward and clears at the result boundary', () => {
  const tracks = [track(1, 1, [[1000, .225, .525], [1300, .825, .525]], { end: 1300 }),
    track(2, 2, [[1200, .525, .525], [1500, .525, .525]])];
  const at = time => build(tracks, { time, duration: 1500 });
  const early = at(1100);
  assert.ok(early.team1.some(Boolean));
  assert.ok(early.team2.every(weight => weight === 0));
  assert.ok(at(1300).team1.every(weight => weight === 0));
  assert.ok(at(1499).team2.some(Boolean));
  for (const time of [-1, 1500, 1510]) assert.ok(at(time).team2.every(weight => weight === 0));
  assert.deepEqual(at(1100), early);
});

test('tiles a non-square crop and uses physical distance on both axes', () => {
  const crop = [.25, .125, .75, .375];
  const grid = build([track(1, 1, [[1000, .5125, .25]]), track(2, 2, [[1000, .24, .25]])], {
    map: { crop }, spanMeters: [2000, 1000],
  });
  assert.deepEqual([grid.cols, grid.rows, grid.stepU, grid.stepV], [20, 5, .025, .05]);
  const across = grid.team1[cellIndex(grid, .5625, .25)];
  const down = grid.team1[cellIndex(grid, .5125, .35)];
  assert.ok(across > 0 && across === down);
  assert.equal(lookupBattlefieldPressure(grid, .26, .25, 2).nearestFriendlySlot, 2);
  assert.equal(lookupBattlefieldPressure(grid, .25, .125, 1).col, 0);
  assert.equal(lookupBattlefieldPressure(grid, .3, .25, 1).col, 2);
  assert.equal(lookupBattlefieldPressure(grid, .3 - Number.EPSILON, .25, 1).col, 1);
  const internalRowEdge = crop[1] + grid.stepV * 2;
  assert.equal(lookupBattlefieldPressure(grid, .3, internalRowEdge, 1).row, 2);
  assert.equal(lookupBattlefieldPressure(grid, .3, internalRowEdge - Number.EPSILON, 1).row, 1);
  assert.equal(lookupBattlefieldPressure(grid, .24, .25, 2), null);
  assert.equal(lookupBattlefieldPressure(grid, NaN, .25, 1), null);
  assert.deepEqual(lookupBattlefieldPressure(grid, .75, .375, 1), {
    col: 19, row: 4, team1Count: 0, team2Count: 0, nearestFriendlySlot: null,
  });
});

test('does not invent missing map scale or accept malformed dimensions and bounds', () => {
  for (const options of [{ widthMeters: undefined }, { heightMeters: 0 }, { duration: NaN },
    { sampleIntervalMs: -1 }, { spanMeters: [2000] }, { spanMeters: null }, { map: { crop: [.25, 0, .2, 1] } }, { map: null }]) {
    assert.equal(build([track(1, 1)], options), null);
  }
  assert.equal(lookupBattlefieldPressure(null, .5, .5, 1), null);
});
