import { execFileSync } from "node:child_process";

export function readDistribution(bytes, { width, height }, expected) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 4 || height < 4 || width * height > 262144)
    throw Error("Invalid distribution dimensions");
  const rgb = execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-f", "webp_pipe", "-i", "pipe:0",
    "-vf", `scale=${width}:${height}:flags=neighbor`, "-threads", "1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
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

// Find a coherent local patch where confirmed passing rays meet stopped rays.
// Keep the unmarked vehicle neutral: a uniform result has no local weak region.
export function distributionPatch(values, width, height) {
  const mask = new Uint8Array(values.length);
  const stride = width + 1;
  const tables = [new Uint32Array(stride * (height + 1)), new Uint32Array(stride * (height + 1))];
  let contact = 0;
  for (let index = 0; index < values.length; index++) {
    contact += Number(values[index] !== 0);
    const offset = (Math.floor(index / width) + 1) * stride + index % width + 1;
    tables.forEach((table, code) => {
      table[offset] = table[offset - 1] + table[offset - stride] - table[offset - stride - 1] + Number(values[index] === code + 1);
    });
  }
  const radius = Math.max(2, Math.round(Math.sqrt(contact) * 0.085));
  let seed = -1, best = 0;
  for (let index = 0; index < values.length; index++) {
    if (values[index] !== 1) continue;
    const y = Math.floor(index / width), x = index % width;
    const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
    const top = Math.max(0, y - radius) * stride, bottom = Math.min(height, y + radius + 1) * stride;
    const [passed, stopped] = tables.map(table => table[bottom + right] - table[bottom + left] - table[top + right] + table[top + left]);
    const score = passed >= 4 && stopped >= 4 ? Math.sqrt(passed * stopped) : 0;
    if (score > best) { seed = index; best = score; }
  }
  if (seed < 0) return { mask, marked: 0 };

  const budget = Math.floor(contact * 0.19);
  const reach = Math.round(Math.sqrt(contact) * 0.21);
  const distances = new Int32Array(values.length).fill(-1);
  const queue = [seed]; distances[seed] = 0;
  let marked = 0;
  for (let i = 0; i < queue.length && marked < budget; i++) {
    const index = queue[i], distance = distances[index], x = index % width;
    if (distance >= reach) break;
    mask[index] = Math.round(255 * Math.min(1, (reach - distance) / Math.max(1, reach * 0.33)));
    marked++;
    for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
      if (values[next] !== 1 || distances[next] !== -1) continue;
      distances[next] = distance + 1;
      queue.push(next);
    }
  }
  if (marked < 12) { mask.fill(0); marked = 0; }
  return { mask, marked };
}
