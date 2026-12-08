/** Refresh only map metadata in a pinned public replay catalogue; keep the decoder unchanged. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { replayMapLayouts } from "./replay-map-layouts.mjs";

const [sourcePath, outputDirectory] = process.argv.slice(2);
assert(
  sourcePath && outputDirectory,
  "Usage: node scripts/build-replay-map-catalog.mjs <pinned-catalog.js> <output-dir>",
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const source = await readFile(sourcePath);
const pin = /^replay-catalog\.([a-f0-9]{16})\.js$/u.exec(basename(sourcePath));
assert(pin && hash(source).startsWith(pin[1]), "Source replay catalogue hash mismatch");
const literal = /^export default (\{[^]*\});\s*$/u.exec(source.toString("utf8"));
assert(literal, "Expected a fixed JSON literal, never executable catalogue code");
const catalog = JSON.parse(literal[1]);
assert(
  catalog.decoder && catalog.layouts && catalog.vehicles && catalog.icons,
  "Incomplete source replay catalogue",
);
const input = await readFile(new URL("../data/ground-maps.json", import.meta.url));
const previousLayouts = Object.keys(catalog.layouts).length;
catalog.layouts = replayMapLayouts(JSON.parse(input).maps);
const bytes = Buffer.from(`export default ${JSON.stringify(catalog)};\n`);
const filename = `replay-catalog.${hash(bytes).slice(0, 16)}.js`;
await mkdir(outputDirectory, { recursive: true });
await writeFile(resolve(outputDirectory, filename), bytes, { mode: 0o644 });
console.log(
  JSON.stringify({
    filename,
    previousLayouts,
    layouts: Object.keys(catalog.layouts).length,
    sourceSha256: hash(source),
    mapDataSha256: hash(input),
    sha256: hash(bytes),
    bytes: bytes.length,
    readAt: new Date().toISOString(),
  }),
);
