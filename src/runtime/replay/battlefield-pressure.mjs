import { GAP_MS, lowerBound, positionAt } from './replay-model.implementation.mjs';

const CELL_METERS = 50;
const RADIUS_METERS = 180;
const RADIUS_SQUARED = RADIUS_METERS ** 2;
const LINK_RADIUS_METERS = 105;
const LINK_MAX_METERS = 500;
const LINK_FADE_METERS = 400;
const MAX_AXIS_CELLS = 160;
const DEFAULT_SAMPLE_INTERVAL_MS = 250;
const FRIENDLY_INK = [78, 217, 250];
const HOSTILE_INK = [255, 157, 88];
const CONTESTED_INK = [208, 175, 254];

const mix = (first, second, fraction) => first + (second - first) * fraction;
const clamp = value => Math.min(1, Math.max(0, value));
const separationSquared = (first, second) => (first.x - second.x) ** 2 + (first.y - second.y) ** 2;

function positive(value) {
  return Number.isFinite(value) && value > 0;
}

function onMap(point) {
  return point && point[1] >= 0 && point[1] <= 1 && point[2] >= 0 && point[2] <= 1;
}

function trustedPosition(track, time, duration, maxGap, maxHold) {
  if (track.air !== false || (track.team !== 1 && track.team !== 2) ||
      !Number.isInteger(track.player) || track.player < 0 || track.player > 255 ||
      (track.end !== null && time >= track.end)) return null;

  const { points } = track;
  const index = lowerBound(points, time);
  const next = points[index];
  if (next?.[0] === time) return onMap(next) ? positionAt(track, time) : null;

  const previous = points[index - 1];
  if (!onMap(previous)) return null;
  if (next) {
    if (!onMap(next) || next[0] > duration || next[0] - previous[0] > maxGap) return null;
  } else if (time - previous[0] > maxHold) return null;
  return positionAt(track, time);
}

function teamLayer(size) {
  return {
    weights: new Float32Array(size),
    counts: new Uint16Array(size),
    slots: new Int16Array(size).fill(-1),
    distances: new Float64Array(size).fill(Infinity),
    positions: [],
  };
}

function joinAdjacentPositions({ positions, weights }, cols, rows, cellWidth, cellHeight) {
  for (let firstIndex = 0; firstIndex < positions.length; firstIndex++) {
    const first = positions[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < positions.length; secondIndex++) {
      const second = positions[secondIndex];
      const lengthSquared = separationSquared(first, second);
      if (!lengthSquared || lengthSquared >= LINK_MAX_METERS ** 2 || positions.some(neighbor =>
        separationSquared(first, neighbor) < lengthSquared && separationSquared(second, neighbor) < lengthSquared
      )) continue;

      const extensionX = second.x - first.x, extensionY = second.y - first.y;
      const fade = clamp((LINK_MAX_METERS - Math.sqrt(lengthSquared)) / (LINK_MAX_METERS - LINK_FADE_METERS));
      const strength = .7 * fade * fade * (3 - 2 * fade);
      const firstCol = Math.max(0, Math.floor((Math.min(first.x, second.x) - LINK_RADIUS_METERS) / cellWidth));
      const lastCol = Math.min(cols - 1, Math.floor((Math.max(first.x, second.x) + LINK_RADIUS_METERS) / cellWidth));
      const firstRow = Math.max(0, Math.floor((Math.min(first.y, second.y) - LINK_RADIUS_METERS) / cellHeight));
      const lastRow = Math.min(rows - 1, Math.floor((Math.max(first.y, second.y) + LINK_RADIUS_METERS) / cellHeight));
      for (let row = firstRow; row <= lastRow; row++) {
        const deltaY = (row + .5) * cellHeight - first.y;
        for (let col = firstCol; col <= lastCol; col++) {
          const deltaX = (col + .5) * cellWidth - first.x;
          const along = clamp((deltaX * extensionX + deltaY * extensionY) / lengthSquared);
          const distanceSquared = (deltaX - along * extensionX) ** 2 + (deltaY - along * extensionY) ** 2;
          if (distanceSquared >= LINK_RADIUS_METERS ** 2) continue;
          const index = row * cols + col;
          const weight = strength * (1 - distanceSquared / LINK_RADIUS_METERS ** 2) ** 2;
          weights[index] = Math.max(weights[index], weight);
        }
      }
    }
  }
}

export function buildBattlefieldPressure({ tracks, time, map, widthMeters, heightMeters, spanMeters = [widthMeters, heightMeters], duration, sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS }) {
  const crop = map?.crop;
  if (!Array.isArray(crop) || crop.length !== 4 || crop.some(value => !Number.isFinite(value) || value < 0 || value > 1) ||
      !Array.isArray(spanMeters) || spanMeters.length !== 2 || !positive(spanMeters[0]) || !positive(spanMeters[1]) ||
      !positive(duration) || !positive(sampleIntervalMs)) return null;
  const [left, top, right, bottom] = crop;
  const [mapWidth, mapHeight] = spanMeters;
  const width = (right - left) * mapWidth, height = (bottom - top) * mapHeight;
  if (!positive(width) || !positive(height)) return null;

  const cellMeters = Math.max(CELL_METERS, Math.max(width, height) / MAX_AXIS_CELLS);
  const cols = Math.min(MAX_AXIS_CELLS, Math.max(1, Math.ceil(width / cellMeters)));
  const rows = Math.min(MAX_AXIS_CELLS, Math.max(1, Math.ceil(height / cellMeters)));
  const stepU = (right - left) / cols, stepV = (bottom - top) / rows;
  const cellWidth = width / cols, cellHeight = height / rows;
  const size = cols * rows;
  const first = teamLayer(size), second = teamLayer(size);
  const contested = new Float32Array(size);
  const grid = {
    crop: [...crop], cols, rows, stepU, stepV, team1: first.weights, team2: second.weights, contested,
    team1Count: first.counts, team2Count: second.counts, nearestTeam1Slot: first.slots, nearestTeam2Slot: second.slots,
  };
  if (!Number.isFinite(time) || time < 0 || time >= duration) return grid;

  const maxGap = Math.min(GAP_MS, sampleIntervalMs * 3);
  const maxHold = Math.min(sampleIntervalMs, GAP_MS / 2);
  for (const track of tracks) {
    const point = trustedPosition(track, time, duration, maxGap, maxHold);
    if (!point) continue;
    const x = (point[1] - left) * mapWidth, y = (point[2] - top) * mapHeight;
    const fromCol = Math.max(0, Math.floor((x - RADIUS_METERS) / cellWidth));
    const toCol = Math.min(cols - 1, Math.floor((x + RADIUS_METERS) / cellWidth));
    const fromRow = Math.max(0, Math.floor((y - RADIUS_METERS) / cellHeight));
    const toRow = Math.min(rows - 1, Math.floor((y + RADIUS_METERS) / cellHeight));
    const { weights, counts, slots, distances, positions } = track.team === 1 ? first : second;
    positions.push({x, y});

    for (let row = fromRow; row <= toRow; row += 1) {
      const dySquared = ((row + .5) * cellHeight - y) ** 2;
      for (let col = fromCol; col <= toCol; col += 1) {
        const distanceSquared = ((col + .5) * cellWidth - x) ** 2 + dySquared;
        if (distanceSquared >= RADIUS_SQUARED) continue;
        const index = row * cols + col;
        weights[index] += (1 - distanceSquared / RADIUS_SQUARED) ** 2;
        counts[index] += 1;
        if (distanceSquared < distances[index] || (distanceSquared === distances[index] && track.player < slots[index])) {
          distances[index] = distanceSquared;
          slots[index] = track.player;
        }
      }
    }
  }

  joinAdjacentPositions(first, cols, rows, cellWidth, cellHeight);
  joinAdjacentPositions(second, cols, rows, cellWidth, cellHeight);
  for (let index = 0; index < size; index += 1) {
    contested[index] = Math.min(first.weights[index], second.weights[index]);
  }
  return grid;
}

function axisIndex(value, start, step, count) {
  const index = Math.min(count - 1, Math.floor((value - start) / step));
  if (index < count - 1 && value >= start + (index + 1) * step) return index + 1;
  if (index > 0 && value < start + index * step) return index - 1;
  return index;
}

export function shadeBattlefieldPressure(grid, width, height, viewerTeam, pixels) {
  const {cols, rows, team1, team2} = grid;
  const allies = viewerTeam === 2 ? team2 : team1;
  const enemies = viewerTeam === 2 ? team1 : team2;
  const axis = (length, cells) => Array.from({length}, (_, index) => {
    const position = Math.max(0, Math.min(cells - 1, (index + .5) * cells / length - .5));
    const first = Math.floor(position);
    return [first, Math.min(first + 1, cells - 1), position - first];
  });
  const horizontal = axis(width, cols), vertical = axis(height, rows);
  for (let row = 0; row < height; row++) {
    const [top, bottom, fractionY] = vertical[row];
    const firstRow = top * cols, secondRow = bottom * cols;
    for (let col = 0; col < width; col++) {
      const [left, right, fractionX] = horizontal[col];
      const a = firstRow + left, b = firstRow + right, c = secondRow + left, d = secondRow + right;
      const friendly = mix(mix(allies[a], allies[b], fractionX), mix(allies[c], allies[d], fractionX), fractionY);
      const hostile = mix(mix(enemies[a], enemies[b], fractionX), mix(enemies[c], enemies[d], fractionX), fractionY);
      const strength = Math.max(friendly, hostile);
      if (strength < .035) continue;
      const contested = clamp((Math.min(friendly, hostile) - .055) * 20);
      const [red, green, blue] = friendly >= hostile ? FRIENDLY_INK : HOSTILE_INK;
      const offset = (row * width + col) * 4;
      pixels[offset] = mix(red, CONTESTED_INK[0], contested);
      pixels[offset + 1] = mix(green, CONTESTED_INK[1], contested);
      pixels[offset + 2] = mix(blue, CONTESTED_INK[2], contested);
      const fill = 82 + 37 * clamp(strength);
      const edge = 31 * (1 - clamp(Math.abs(strength - .085) * 23));
      pixels[offset + 3] = (fill + edge + 20 * contested) * clamp((strength - .035) * 24);
    }
  }
}

export function lookupBattlefieldPressure(grid, u, v, friendlyTeam) {
  if (!grid || !Number.isFinite(u) || !Number.isFinite(v)) return null;
  const [left, top, right, bottom] = grid.crop;
  if (u < left || u > right || v < top || v > bottom) return null;
  const col = axisIndex(u, left, grid.stepU, grid.cols);
  const row = axisIndex(v, top, grid.stepV, grid.rows);
  const index = row * grid.cols + col;
  const slot = friendlyTeam === 1 ? grid.nearestTeam1Slot[index] : friendlyTeam === 2 ? grid.nearestTeam2Slot[index] : -1;
  return { col, row, team1Count: grid.team1Count[index], team2Count: grid.team2Count[index], nearestFriendlySlot: slot < 0 ? null : slot };
}
