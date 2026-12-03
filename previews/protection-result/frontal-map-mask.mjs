import presentation from "../../data/protection-presentation.json" with { type: "json" };
import { isRunningTrack, isRunningWheel } from "./frontal-map.mjs";

export function frontalFenderMask(vehicleId) {
  return Object.hasOwn(presentation.frontalFenderMasks, vehicleId) ? presentation.frontalFenderMasks[vehicleId] : null;
}

// Keep the same sorted, one-based IDs as createFrontalSampler. Only exact
// identities are safe: mixed roots and numbered neighbors are not aliases.
export function createFrontalPartLookup(parts = {}) {
  const ids = new Map(Object.keys(parts).sort().map((name, i) => [name, i + 1]));
  return node => {
    const name = Object.hasOwn(parts, node) ? node : `${node}_dm`;
    return { part: ids.has(name) ? parts[name] : undefined, id: ids.get(name) ?? 0 };
  };
}

// Display policy only: barrels and tracks retain their original material.
// Their collision/shot results remain available to the actual solver.
export function isUnpaintedProtectionPart(node, part) {
  return isRunningTrack(node, part) || isRunningWheel(node)
    || /^(?:(?:gun|cannon)_)?barrel(?:_\d+)*(?:_dm)?$/i.test(node)
    || /^(?:tank_barrel|tank_traks)$/.test(part?.material?.className ?? part?.properties?.armorClass ?? "");
}

export function protectionDisplayTexels(texels, surfaceTexels, excludedIds) {
  if (!surfaceTexels || !excludedIds.size) return texels;
  let display = texels;
  for (let offset = 0; offset < texels.length; offset += 4) {
    if (!excludedIds.has(surfaceTexels[offset] * 256 + surfaceTexels[offset + 1])) continue;
    if (display === texels) display = texels.slice();
    display[offset + 3] = 0;
  }
  return display;
}

export function frontalPaintKind(node, part, fenders, material = null) {
  if (isUnpaintedProtectionPart(node, part) || fenders?.nodes.includes(node)) return 0;
  // These are separate draw elements, including glass/net inside a mixed root.
  const colorName = material?.colorName ?? (typeof material?.color === "string" ? material.color : "");
  if (/(?:^|_)tracks?(?:_|$)/i.test(colorName) || /(?:^|_)barrel(?:_|$)/i.test(colorName)) return 0;
  if (/(?:^|_)glass(?:_|$)/i.test(material?.class ?? "") || /^net(?:_[a-z0-9]+)*_c$/i.test(colorName)) return 0;
  // Do not generalize decor, chassis, bone or gun: those also contain armor,
  // rubber skirts, spare tracks and the mantlet. Known parts take precedence.
  if (!part && /^(?:suspension_|ex_lantern_|bone_mg_)/i.test(node)) return 0;
  // The 88A's narrow outer fender lips share the body mesh. Carry a distinct
  // attribute through batching so the shader can mask those lips in model space.
  return node === fenders?.bodyNode ? 2 : 1;
}

// Blend tiny, fully surrounded display islands into their surroundings. Preserve the
// verdict itself and all samples along unknowns, gaps and separate surfaces.
export function cleanFrontalPaint(texels, frame, region) {
  const { width, height, step, minX, maxX, maxY } = frame;
  const size = width * height, depthRange = maxX - minX;
  const depth = new Uint16Array(size);
  for (let i = 0; i < size; i++) depth[i] = (texels[i * 4 + 1] << 8) | texels[i * 4 + 2];
  const limit = step * 2.6 * 65535 / depthRange;
  const regionDepth = region ? (region.minX - minX) * 65535 / depthRange : Infinity;
  const visited = new Uint8Array(size), queue = new Int32Array(size);
  let display = texels;
  for (let seed = 0; seed < size; seed++) {
    const verdict = texels[seed * 4];
    if (visited[seed] || (verdict !== 1 && verdict !== 2)) continue;
    const seedY = Math.floor(seed / width);
    let count = 1, enclosed = true, inRegion = Boolean(region);
    let left = seed % width, right = left, top = seedY, bottom = seedY;
    queue[0] = seed;
    visited[seed] = 1;
    for (let head = 0; head < count; head++) {
      const i = queue[head], x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (inRegion && (maxY - (y + 0.5) * step > region.maxY || depth[i] < regionDepth)) inRegion = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!(dx || dy)) continue;
        const diagonal = dx !== 0 && dy !== 0;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) { enclosed = false; continue; }
        const next = ny * width + nx, adjacent = texels[next * 4];
        if ((adjacent !== 1 && adjacent !== 2) || Math.abs(depth[i] - depth[next]) > limit * (diagonal ? Math.SQRT2 : 1)) {
          enclosed = false;
        } else if (adjacent === verdict && !visited[next]) {
          visited[next] = 1;
          queue[count++] = next;
        }
      }
    }
    const span = Math.max(right - left, bottom - top) + 1;
    if (!enclosed || count > (inRegion ? region.maxIslandCells : 5) || span > (inRegion ? region.maxIslandSpan : 3)) continue;
    if (display === texels) display = texels.slice();
    for (let j = 0; j < count; j++) display[queue[j] * 4 + 3] = 144;
  }
  return display;
}
