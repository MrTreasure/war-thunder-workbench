import presentation from "../../data/protection-presentation.json" with { type: "json" };
import { isRunningTrack, isRunningWheel } from "./frontal-map.mjs";

export function frontalFenderMask(vehicleId) {
  return Object.hasOwn(presentation.frontalFenderMasks, vehicleId) ? presentation.frontalFenderMasks[vehicleId] : null;
}

export function frontalPaintKind(node, part, fenders) {
  if (isRunningTrack(node, part) || isRunningWheel(node) || fenders?.nodes.includes(node)) return 0;
  // The 88A's narrow outer fender lips share the body mesh. Carry a distinct
  // attribute through batching so the shader can mask those lips in model space.
  return node === fenders?.bodyNode ? 2 : 1;
}

// Suppress tiny enclosed islands on one continuous surface. This runs once on
// the uploaded color map; the worker's verdicts, depths and unknowns stay intact.
export function cleanFrontalPaint(texels, frame, region) {
  if (!region) return texels;
  const { width, height, step, minX, maxX, maxY } = frame;
  const size = width * height, depthRange = maxX - minX;
  const depth = new Uint16Array(size);
  for (let i = 0; i < size; i++) depth[i] = (texels[i * 4 + 1] << 8) | texels[i * 4 + 2];
  const limit = step * 2.6 * 65535 / depthRange;
  const minDepth = (region.minX - minX) * 65535 / depthRange;
  const visited = new Uint8Array(size), queue = new Int32Array(size);
  let display = texels;
  for (let seed = 0; seed < size; seed++) {
    const verdict = texels[seed * 4];
    if (visited[seed] || (verdict !== 1 && verdict !== 2)) continue;
    const seedY = Math.floor(seed / width);
    if (maxY - (seedY + 0.5) * step > region.maxY || depth[seed] < minDepth) continue;
    let count = 1, enclosed = true, left = seed % width, right = left, top = seedY, bottom = seedY;
    queue[0] = seed;
    visited[seed] = 1;
    for (let head = 0; head < count; head++) {
      const i = queue[head], x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (maxY - (y + 0.5) * step > region.maxY || depth[i] < minDepth) enclosed = false;
      for (let side = 0; side < 4; side++) {
        if ((side === 0 && x === 0) || (side === 1 && x === width - 1) ||
            (side === 2 && y === 0) || (side === 3 && y === height - 1)) {
          enclosed = false;
          continue;
        }
        const next = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - width : i + width;
        const adjacent = texels[next * 4];
        if ((adjacent !== 1 && adjacent !== 2) || Math.abs(depth[i] - depth[next]) > limit) {
          enclosed = false;
        } else if (adjacent === verdict && !visited[next]) {
          visited[next] = 1;
          queue[count++] = next;
        }
      }
    }
    if (!enclosed || count > region.maxIslandCells || Math.max(right - left, bottom - top) + 1 > region.maxIslandSpan) continue;
    if (display === texels) display = texels.slice();
    for (let j = 0; j < count; j++) display[queue[j] * 4] = 3 - verdict;
  }
  return display;
}
