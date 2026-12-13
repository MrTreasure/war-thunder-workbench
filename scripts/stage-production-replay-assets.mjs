import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { productionReplayCatalog } from "../src/replay-browser-release.mjs";

const [source, target] = process.argv.slice(2);
assert(source && target, "Usage: node scripts/stage-production-replay-assets.mjs <assets> <empty output directory>");
assert.equal((await readdir(target)).length, 0, "Replay publication input must be empty");
const destination = resolve(target, "replay/v1");
const fileName = /^(?:\/war-thunder-trees\/assets\/|\.\.\/assets\/)?(replay-[A-Za-z0-9_-]+\.([a-f0-9]{16})\.(?:js|zip|wasm|txt|svg|webp|avif))$/u;
const catalogueBytes = await readFile(resolve(source, productionReplayCatalog));
const catalogue = JSON.parse(/^export default ([^\n]+);\n$/u.exec(catalogueBytes.toString())?.[1] ?? "");
const paths = new Set([productionReplayCatalog, catalogue.decoder.runtime, catalogue.decoder.wasm, catalogue.decoder.dictionary,
  catalogue.sourceURL, ...Object.values(catalogue.icons), ...Object.values(catalogue.awardIcons).flatMap(layers => layers.map(layer => layer.src))]);
await mkdir(destination, { recursive: true });
const files = new Set();
for (const path of paths) {
  const match = fileName.exec(path);
  assert(match, `Invalid replay resource: ${path}`);
  const [, filename, hash] = match;
  if (files.has(filename)) continue;
  const bytes = await readFile(resolve(source, filename));
  assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 16), hash, filename);
  await writeFile(resolve(destination, filename), bytes, { flag: "wx" });
  files.add(filename);
}
console.log(`Staged ${files.size} verified public replay resources; no raw recordings included.`);
