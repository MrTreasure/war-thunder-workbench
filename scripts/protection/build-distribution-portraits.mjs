// Offline publication input: reuse verified game textures and project the sampled
// weak region onto the front of the same model. This starts no public service.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { distributionPortraitMask, readDistribution } from "../../docs/tank-weakpoints-preview/distribution-patch.mjs";

const [source, resources, destination, ...ids] = process.argv.slice(2);
if (!destination) throw Error("Usage: build-distribution-portraits.mjs <sample dir> <native assets> <output dir> [vehicle IDs]");
const workers = Number(process.env.WT_DISTRIBUTION_WORKERS ?? 1);
if (!Number.isInteger(workers) || workers < 1 || workers > 3) throw Error("Expected 1–3 distribution workers");
const root = resolve(import.meta.dirname, "../..");
const wasm = join(root, "artifacts/private-native-browser/decoder.wasm");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const json = async path => JSON.parse(await readFile(path));
const registry = await json(join(root, "data/protection-native-registry.json"));
const manifest = await json(join(source, "manifest.json"));
const previous = await json(join(destination, "manifest.json")).catch(() => ({ portraits: {} }));
const version = hash(Buffer.concat(await Promise.all([
  import.meta.filename, join(import.meta.dirname, "distribution-portrait.mjs"), wasm,
  join(root, "docs/tank-weakpoints-preview/distribution-patch.mjs"),
  ...["native-worker.js", "native-models.js", "render-models.js"].map(file => join(root, "previews/protection-result", file)),
].map(path => readFile(path)))));
const portraits = { ...previous.portraits };
const failures = {};
await mkdir(join(destination, "assets"), { recursive: true });
const sharedFiles = new Set([
  "/data/protection-site.json", "/data/protection-presentation.json",
  "/scripts/protection/distribution-portrait.mjs",
  ...["native-worker.js", "native-decoder.mjs", "native-cache.mjs", "native-models.js", "render-models.js", "model-cache.mjs", "geometry.mjs", "collision-bvh.mjs", "resource-storage.mjs"].map(file => "/previews/protection-result/" + file),
]);
const entry = `<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module" src="/scripts/protection/distribution-portrait.mjs"></script>`;
const verified = new Map();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/") { res.writeHead(200, { "Content-Type": "text/html" }).end(entry); return; }
    if (url.pathname === "/decoder.wasm") { res.writeHead(200, { "Content-Type": "application/wasm" }).end(await readFile(wasm)); return; }
    const key = url.pathname.slice("/resource/".length), resource = url.pathname.startsWith("/resource/") && /^[a-z0-9.-]+\.bin$/.test(key) && registry.resources[key];
    if (resource) {
      const bytes = await readFile(join(resources, key));
      if (bytes.length !== resource.size || (!verified.has(key) && hash(bytes) !== resource.sha256)) throw Error(`Resource integrity: ${key}`);
      verified.set(key, true);
      res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(bytes);
      return;
    }
    const three = /^\/three\/(build|src|examples\/jsm)\/[\w./-]+\.js$/.test(url.pathname) && !url.pathname.includes("..") && !url.pathname.includes("//");
    if (!three && !sharedFiles.has(url.pathname)) { res.writeHead(404).end(); return; }
    const file = three ? join(root, "node_modules", url.pathname) : join(root, url.pathname);
    const bytes = await readFile(file);
    res.writeHead(200, { "Content-Type": file.endsWith(".json") ? "application/json" : "text/javascript" }).end(bytes);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const queue = manifest.records.filter(record => !ids.length || ids.includes(record.modelId));
  let completed = 0;
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    const page = await browser.newPage();
    page.on("console", message => { if (message.type() === "error") console.error(message.text()); });
    page.on("pageerror", error => console.error(error.message));
    page.on("response", response => { if (response.status() >= 400) console.error(response.status(), new URL(response.url()).pathname); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => typeof window.renderDistribution === "function", null, { timeout: 15000 });
    while (queue.length) {
      const record = queue.shift(), id = record.modelId;
      try {
        const target = registry.targets[id];
        const signature = hash(JSON.stringify([version, record.imageSHA256, record.datasetSHA256, record.sampling, target]));
        const saved = portraits[id];
        if (saved?.signature === signature) {
          const bytes = await readFile(join(destination, saved.image)).catch(() => null);
          if (bytes && hash(bytes) === saved.sha256) { completed++; continue; }
        }
        const samples = await readFile(join(source, record.image));
        if (hash(samples) !== record.imageSHA256) throw Error("Sample integrity failure");
        const { sampling, counts } = record;
        const { mask, marked, precise88A, lower } = distributionPortraitMask(record, readDistribution(samples, sampling, counts));
        const targetBytes = await readFile(join(root, "data/generated/protection-targets", `${id}.json`));
        if (targetBytes.length !== target.dataBytes || hash(targetBytes) !== target.dataSha256) throw Error("Target identity mismatch");
        const { rendering: { hiddenNodes } } = JSON.parse(targetBytes);
        const keys = new Set([target.descriptor, target.pack, ...Object.values(target.textures).map(texture => (texture.hq ?? texture.base).key)]);
        const resources = Object.fromEntries([...keys].map(key => [key, true]));
        const base64 = await page.evaluate(args => window.renderDistribution(...args), [{ ...target, data: { rendering: { hiddenNodes } } }, resources, sampling, Array.from(mask), { precise88A, lower }]);
        const rendered = Buffer.from(base64.image, "base64");
        // Keep 88A's narrow overlay precision through WebP encoding.
        const image = precise88A ? execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1",
          "-f", "png_pipe", "-i", "pipe:0", "-frames:v", "1", "-c:v", "libwebp", "-lossless", "1",
          "-compression_level", "5", "-threads", "1", "-f", "webp", "pipe:1"],
        { input: rendered, maxBuffer: 2_000_000 }) : rendered;
        if (image.length < 2500 || image.length > 2_000_000 || image.toString("ascii", 8, 12) !== "WEBP") throw Error(`Invalid vehicle portrait: ${image.length} ${image.toString("ascii", 8, 12)} ${JSON.stringify({ box: base64.box, triangles: base64.triangles })}`);
        const sha256 = hash(image), file = `assets/weakpoints-${id}-distribution.${sha256.slice(0, 16)}.webp`;
        await writeFile(join(destination, file), image);
        portraits[id] = { image: file, bytes: image.length, sha256, samplesSha256: record.imageSHA256, signature, marked, ...(base64.detailAudit ? { detailAudit: base64.detailAudit } : {}) };
        console.log(++completed, id, marked, image.length);
      } catch (error) { delete portraits[id]; failures[id] = error.message.split("\n")[0]; console.error(id, failures[id]); }
    }
    await page.close();
  }));
} finally { await browser?.close(); server.close(); }
await writeFile(join(destination, "manifest.tmp"), JSON.stringify({ version, portraits, failures }, null, 2));
await rename(join(destination, "manifest.tmp"), join(destination, "manifest.json"));
console.log(JSON.stringify({ portraits: Object.keys(portraits).length, failures }));
if (Object.keys(failures).length) process.exitCode = 1;
