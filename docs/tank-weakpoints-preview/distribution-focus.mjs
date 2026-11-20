import { execFileSync } from "node:child_process";

export function distributionFocus(bytes, { width, height }, expected) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 4 || height < 4 || width * height > 262144)
    throw Error("Invalid distribution dimensions");
  const rgb = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-f", "webp_pipe", "-i", "pipe:0",
    "-vf", `scale=${width}:${height}:flags=neighbor`, "-threads", "1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
  { input: bytes, maxBuffer: width * height * 3 + 4096 });
  if (rgb.length !== width * height * 3) throw Error("Incomplete distribution raster");

  const colors = new Map([[0x12191d, "miss"], [0x41ff18, "penetrated"], [0xff3b28, "stopped"], [0xa9b9c8, "unknown"]]);
  const counts = { miss: 0, penetrated: 0, stopped: 0, unknown: 0 };
  const stride = width + 1;
  const green = new Uint32Array(stride * (height + 1));
  const red = new Uint32Array(green.length);
  let left = width, top = height, right = 0, bottom = 0;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const verdict = colors.get(rgb.readUIntBE((row * width + column) * 3, 3));
      if (!verdict) throw Error("Unexpected distribution color");
      counts[verdict]++;
      const offset = (row + 1) * stride + column + 1;
      for (const [table, included] of [[green, verdict === "penetrated"], [red, verdict === "stopped"]])
        table[offset] = table[offset - 1] + table[offset - stride] - table[offset - stride - 1] + Number(included);
      if (verdict === "miss") continue;
      left = Math.min(left, column); top = Math.min(top, row);
      right = Math.max(right, column + 1); bottom = Math.max(bottom, row + 1);
    }
  }
  if (Object.keys(counts).some(key => counts[key] !== expected[key])) throw Error("Distribution samples differ from manifest");
  if (!counts.penetrated) return null;

  const spanX = right - left, spanY = bottom - top;
  const windowX = Math.max(1, Math.floor(spanX * 0.3));
  const windowY = Math.max(1, Math.floor(spanY * 0.34));
  const area = windowX * windowY;
  function sum(table, column, row) {
    const start = row * stride + column, end = start + windowY * stride;
    return table[end + windowX] - table[end] - table[start + windowX] + table[start];
  }
  let best = null;
  for (let row = top; row <= bottom - windowY; row++) {
    for (let column = left; column <= right - windowX; column++) {
      const passed = sum(green, column, row);
      if (!passed) continue;
      const blocked = sum(red, column, row);
      const distance = Math.hypot((column + windowX / 2 - (left + right) / 2) / spanX,
        (row + windowY / 2 - (top + bottom) / 2) / spanY);
      const score = (passed + 2 * Math.min(passed, blocked)) / area - 0.15 * distance;
      if (!best || score > best.score) best = { column, row, score };
    }
  }
  const percent = (pixels, total) => Number((pixels / total * 100).toFixed(5));
  return [percent(best.row, height), percent(width - best.column - windowX, width),
    percent(height - best.row - windowY, height), percent(best.column, width)];
}
