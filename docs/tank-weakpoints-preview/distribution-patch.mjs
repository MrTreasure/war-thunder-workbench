import { execFileSync } from "node:child_process";

export function readDistribution(bytes, { width, height, nativeGrid }, expected) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 4 || height < 4 || width * height > (nativeGrid ? 1048576 : 262144))
    throw Error("Invalid distribution dimensions");
  if (nativeGrid) {
    const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-f", "webp_pipe", "-i", "pipe:0",
      "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json"],
    { input: bytes, maxBuffer: 4096 }));
    if (metadata.streams?.[0]?.width !== width || metadata.streams?.[0]?.height !== height)
      throw Error("Native raster dimensions differ from the sample grid");
  }
  const rgb = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-f", "webp_pipe", "-i", "pipe:0",
    ...(nativeGrid ? [] : ["-vf", `scale=${width}:${height}:flags=neighbor`]),
    "-threads", "1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
  { input: bytes, maxBuffer: width * height * 3 + 4096 });
  if (rgb.length !== width * height * 3) throw Error("Incomplete distribution raster");
  const colors = [0x12191d, 0x41ff18, 0xff3b28, 0xa9b9c8];
  const counts = [0, 0, 0, 0];
  const values = Uint8Array.from({ length: width * height }, (_, index) => {
    const code = colors.indexOf(rgb.readUIntBE(index * 3, 3));
    if (code < 0) throw Error("Unexpected distribution color");
    counts[code]++;
    return code;
  });
  if (["miss", "penetrated", "stopped", "unknown"].some((key, index) => counts[index] !== expected[key]))
    throw Error("Distribution samples differ from manifest");
  return values;
}

// Mark representative local patches only where passing and stopped rays coexist.
// A vehicle part left neutral carries no verdict.
export function distributionPatch(values, width, height) {
  const mask = new Uint8Array(values.length);
  const stride = width + 1;
  const tables = [new Uint32Array(stride * (height + 1)), new Uint32Array(stride * (height + 1))];
  let contact = 0, firstRow = height;
  for (let index = 0; index < values.length; index++) {
    const row = Math.floor(index / width);
    if (values[index] !== 0) { contact++; firstRow = Math.min(firstRow, row); }
    const offset = (row + 1) * stride + index % width + 1;
    tables.forEach((table, code) => {
      table[offset] = table[offset - 1] + table[offset - stride] - table[offset - stride - 1] + Number(values[index] === code + 1);
    });
  }
  const budget = Math.floor(contact * 0.19), minPatch = 12, maxPatches = 6;
  const radius = Math.max(2, Math.round(Math.sqrt(contact) * 0.085));
  const reach = Math.max(3, Math.round(radius * 1.65));
  const bandHeight = radius * 2, spacing = radius * 2.4;
  const limit = Math.floor(budget / maxPatches);
  if (budget < minPatch) return { mask, marked: 0, patches: 0 };

  const candidates = [];
  for (let index = 0; index < values.length; index++) {
    if (values[index] !== 1) continue;
    const y = Math.floor(index / width), x = index % width;
    const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
    const top = Math.max(0, y - radius) * stride, bottom = Math.min(height, y + radius + 1) * stride;
    const [passed, stopped] = tables.map(table => table[bottom + right] - table[bottom + left] - table[top + right] + table[top + left]);
    if (passed >= 4 && stopped >= 4) candidates.push({ index, x, y, score: passed * stopped, band: Math.floor((y - firstRow) / bandHeight) });
  }
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);

  const seeds = [], bands = new Set();
  const visited = new Uint8Array(values.length);
  let marked = 0;
  function mark(seed) {
    if (mask[seed.index] || seeds.some(other => (other.x - seed.x) ** 2 + (other.y - seed.y) ** 2 < spacing ** 2)) return;
    const allowance = Math.min(budget - marked, Math.max(minPatch, limit));
    if (allowance < minPatch) return;
    const queue = [seed.index], distances = [0];
    visited[seed.index] = 1;
    let count = 0;
    for (; count < queue.length && count < allowance; count++) {
      const index = queue[count], distance = distances[count], x = index % width;
      if (distance + 1 >= reach) continue;
      for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (values[next] !== 1 || mask[next] || visited[next]) continue;
        visited[next] = 1;
        queue.push(next);
        distances.push(distance + 1);
      }
    }
    if (count >= minPatch) {
      for (let i = 0; i < count; i++) {
        mask[queue[i]] = Math.round(255 * Math.min(1, (reach - distances[i]) / Math.max(1, reach * 0.45)));
      }
      marked += count;
      seeds.push(seed);
      bands.add(seed.band);
    }
    for (const index of queue) visited[index] = 0;
  }

  // Prefer distinct rows of the silhouette before adding more patches to the
  // same area, so a strong turret boundary cannot hide a lower isolated patch.
  for (const distinctBands of [true, false]) {
    for (const seed of candidates) {
      if (seeds.length >= maxPatches || budget - marked < minPatch) break;
      if (!distinctBands || !bands.has(seed.band)) mark(seed);
    }
  }
  return { mask, marked, patches: seeds.length };
}

// Gallery framing for the two Challenger 2 variants sharing this exact frontal
// sample. Keep the green that the ray grid reports on the lower front plate;
// leave turrets, optics and running gear in their original texture.
function challengerFrontPatch(values, width) {
  const lower = { left: 81, right: 176, top: 124, bottom: 150 };
  const mask = new Uint8Array(values.length);
  let marked = 0;
  {
    const { left, right, top, bottom } = lower;
    for (let y = top; y < bottom; y++) {
      const inset = Math.round((y - top) * 9 / (bottom - top));
      for (let x = left + inset; x < right - inset; x++) {
        const index = y * width + x;
        if (values[index] !== 1) continue;
        // Ignore one-sample islands without changing any stopped/unknown ray.
        if ([index - 1, index + 1, index - width, index + width].filter(i => values[i] === 1).length < 2) continue;
        const edge = Math.min((x - left - inset + 1) / 4, (right - inset - x) / 4,
          (y - top + 1) / 3, (bottom - y) / 3, 1);
        mask[index] = Math.round(edge * 255);
        marked++;
      }
    }
  }
  return { mask, marked, precise88A: false, lower, lighting: "daylight" };
}

// This window was checked against the visible hull of the exact 88A source raster.
// Pixels retain their source verdict; the window adds no new simulation results.
export function distributionPortraitMask(record, values) {
  const { width, height } = record.sampling;
  const precise88A = record.modelId === "cn_ztz_88a";
  if (record.sampling.nativeGrid) {
    let marked = 0;
    const mask = Uint8Array.from(values, code => {
      if (code !== 1) return 0;
      marked++;
      return 255;
    });
    // Exact-sample diagnostic: don't promote unknown/stopped pixels or invent a box around a part.
    return { mask, marked, precise88A, lower: null };
  }
  if (width === 256 && height === 192 && /^uk_challenger_ii(?:_yt_cup_2019)?$/.test(record.modelId) &&
      record.imageSHA256 === "022525562eb272fb37704be3a2da66ac67d304f3f03b4eb36f4e9e1b913039f1") {
    return challengerFrontPatch(values, width);
  }
  const result = distributionPatch(values, width, height);
  if (!precise88A || width !== 256 || height !== 192 ||
      record.imageSHA256 !== "b3464255ed27cabd9a8b07cc062276be40ed747b8c65cd8eb4b5245a83889be0") {
    return { ...result, precise88A, lower: null };
  }
  const lower = { left: 94, right: 161, top: 133, bottom: 150 };
  const budget = Math.floor((values.length - record.counts.miss) * 0.19);
  const updates = [];
  let additions = 0;
  for (let y = lower.top; y < lower.bottom; y++) {
    for (let x = lower.left; x < lower.right; x++) {
      const index = y * width + x;
      if (values[index] !== 1) continue;
      const edge = Math.min((x + 1 - lower.left) / 9, (lower.right - x) / 9, (y + 1 - lower.top) / 4, 1);
      updates.push([index, Math.round(edge * 255)]);
      additions += Number(!result.mask[index]);
    }
  }
  if (updates.length < 12 || result.marked + additions > budget) throw Error("88A front hull overlay does not match its source");
  for (const [index, opacity] of updates) result.mask[index] = Math.max(opacity, result.mask[index]);
  return { ...result, marked: result.marked + additions, precise88A, lower };
}
