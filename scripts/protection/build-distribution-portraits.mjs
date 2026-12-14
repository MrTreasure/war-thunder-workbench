// Local-only browser captures. Current solver + shared live renderer, historical
// attack conditions, fresh targets; no public service or authenticated fetch.
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { build } from "esbuild";
import { prepareCaptureField } from "./prepare-capture-field.mjs";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";
import { shellPenetration } from "../../previews/protection-result/ballistics.mjs";

const [source, resources, destination, ...ids] = process.argv.slice(2);
if (!destination) throw Error("Usage: build-distribution-portraits.mjs <historical portrait dir> <native assets> <output dir> [vehicle IDs]");
const workers = Number(process.env.WT_DISTRIBUTION_WORKERS ?? 1);
if (!Number.isInteger(workers) || workers < 1 || workers > 3) throw Error("Expected 1–3 distribution workers");
const root = resolve(import.meta.dirname, "../.."), wasm = join(root, "artifacts/private-native-browser/decoder.wasm");
const garage = join(root, "artifacts/private-protection-garage/regular.glb"), garageMetadata = join(root, "data/protection-garage-regular.json");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const json = async path => JSON.parse(await readFile(path));
const registry = await json(join(root, "data/protection-native-registry.json"));
const ammunition = await json(join(root, "data/protection-ammunition.json"));
const historical = await json(join(source, "manifest.json"));
const previous = await json(join(destination, "manifest.json")).catch(() => ({ portraits: {} }));
const bundled = await build({ entryPoints: [join(root, "scripts/protection/distribution-portrait.mjs")], bundle: true, write: false, format: "esm", platform: "browser", metafile: true });
const sharedFiles = new Set(["native-worker.js", "native-decoder.mjs", "native-cache.mjs", "native-material-layers.mjs"].map(file => "/previews/protection-result/" + file));
const sharedBytes = new Map(await Promise.all([...sharedFiles].map(async path => [path, await readFile(join(root, path))])));
// Bundle inputs cover all shared shading helpers, not just the capture adapter.
const version = hash(Buffer.concat(await Promise.all([
  import.meta.filename, ...Object.keys(bundled.metafile.inputs).map(path => resolve(root, path)),
  ...[...sharedFiles].map(path => join(root, path)), wasm, garageMetadata,
].sort().map(path => readFile(path)))));
const portraits = { ...previous.portraits }, failures = {};
const catalog = await json(join(root, "data/tank-weakpoints-samples.json"));
const captures = await json(join(root, "data/weakpoint-game-captures.json"));
const captureIds = new Set((captures.captures ?? []).map(item => item.vehicleId));
captureIds.add("cn_ztz_88a");
const decode = await createNativeDecoder(await readFile(wasm));
await mkdir(join(destination, "assets"), { recursive: true });
const entry = '<!doctype html><meta charset="utf-8"><script type="module" src="/scripts/protection/distribution-portrait.mjs"></script>';
const verified = new Map();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/") { res.writeHead(200, { "Content-Type": "text/html" }).end(entry); return; }
    if (url.pathname === "/scripts/protection/distribution-portrait.mjs") { res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundled.outputFiles[0].contents); return; }
    if (url.pathname === "/decoder.wasm") { res.writeHead(200, { "Content-Type": "application/wasm" }).end(await readFile(wasm)); return; }
    if (url.pathname === "/portrait-garage.glb") {
      const bytes = await readFile(garage), expected = await json(garageMetadata);
      if (bytes.length !== expected.bytes || hash(bytes) !== expected.sha256) throw Error("Garage integrity failure");
      res.writeHead(200, { "Content-Type": "model/gltf-binary" }).end(bytes); return;
    }
    const key = url.pathname.slice("/resource/".length), resource = url.pathname.startsWith("/resource/") && /^[a-z0-9.-]+\.bin$/.test(key) && registry.resources[key];
    if (resource) {
      const bytes = await readFile(join(resources, key));
      if (bytes.length !== resource.size || (!verified.has(key) && hash(bytes) !== resource.sha256)) throw Error(`Resource integrity: ${key}`);
      verified.set(key, true);
      res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(bytes); return;
    }
    if (!sharedFiles.has(url.pathname)) { res.writeHead(404).end(); return; }
    const bytes = sharedBytes.get(url.pathname);
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(bytes);
  } catch (error) { console.error("capture resource", error.message); if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let browser, completed = 0;
try {
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const queue = catalog.models.filter(model => !captureIds.has(model.id) && (!ids.length || ids.includes(model.id)));
  const stop = () => { queue.splice(0); process.exitCode = 1; };
  process.once("SIGTERM", stop); process.once("SIGINT", stop);
  async function save() {
    // Calls share one Node event loop; distinct temp paths make concurrent saves
    // complete-file atomic. Final save below includes the full completed batch.
    const path = join(destination, `manifest.${randomUUID()}.tmp`);
    await writeFile(path, JSON.stringify({ version, portraits, failures }, null, 2));
    await rename(path, join(destination, "manifest.json"));
  }
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(240000);
    page.on("pageerror", error => console.error("browser", error.message));
    page.on("console", message => { if (message.type() === "error") console.error(message.text().slice(0, 300)); });
    async function ready() {
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(() => typeof window.renderDistribution === "function", null, { timeout: 60000 });
    }
    await ready();
    while (queue.length) {
      const { id } = queue.shift(), started = performance.now();
      try {
        const original = historical.portraits[id], target = registry.targets[id];
        if (!original || !target) throw Error("Missing historical portrait or current target");
        const field = await prepareCaptureField({ vehicleId: id, originalRecord: original, manifestPath: join(source, "manifest.json"), resourceDirectory: resources, cacheDirectory: join(destination, "fields") });
        const signature = hash(JSON.stringify([version, field.cache.key, target, original.role]));
        const saved = portraits[id];
        if (saved?.signature === signature && saved.views?.length === 2) {
          const verified = await Promise.all(saved.views.map(async view => hash(await readFile(join(destination, view.image))) === view.sha256));
          if (verified.every(Boolean)) { completed++; console.log(completed, id, "cached"); continue; }
        }
        const targetBytes = await readFile(join(root, "data/generated/protection-targets", `${id}.json`));
        if (targetBytes.length !== target.dataBytes || hash(targetBytes) !== target.dataSha256) throw Error("Target identity mismatch");
        const data = JSON.parse(targetBytes), collisionKey = target.collisionPack ?? target.pack;
        const pack = await readFile(join(resources, collisionKey)), packProof = registry.resources[collisionKey];
        if (pack.length !== packProof.size || hash(pack) !== packProof.sha256) throw Error("Collision identity mismatch");
        data.collision = decode(4, pack, { model: target.model }).metadata;
        const hidden = new Set(data.rendering.hiddenNodes);
        for (const node of data.collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ""));
        const keys = new Set([target.descriptor, target.pack, ...Object.values(target.textures).map(texture => (texture.hq ?? texture.base).key)]);
        const resourceKeys = Object.fromEntries([...keys].map(key => [key, true]));
        const input = field.frame ? { frame: field.frame, texels: Array.from(field.texels), surfaceTexels: Array.from(field.surfaceTexels), marginBytes: Array.from(new Uint8Array(field.margins.buffer, field.margins.byteOffset, field.margins.byteLength)) } : { frame: null };
        console.log("render", id, field.marked, field.timing?.sampleMs ?? 0);
        const rendered = await page.evaluate(args => window.renderDistribution(...args), [{ ...target, data }, resourceKeys, input]);
        const role = original.role, views = [];
        for (const view of rendered.views) {
          const bytes = Buffer.from(view.image, "base64");
          if (bytes.length < 2500 || bytes.length > 2_000_000 || bytes.toString("ascii", 8, 12) !== "WEBP") throw Error(`Invalid portrait: ${bytes.length}`);
          const sha256 = hash(bytes), suffix = role === "distribution" ? "distribution" : "exterior";
          const image = `assets/weakpoints-${id}-${suffix}${view.view === "front" ? "" : "-oblique"}.${sha256.slice(0, 16)}.webp`;
          await writeFile(join(destination, image), bytes);
          views.push({ view: view.view, image, sha256, bytes: bytes.length, width: view.width, height: view.height });
        }
        const sourceRecord = field.frame ? { ...original.sourceRecord, datasetSHA256: target.dataSha256,
          imageSHA256: hash(Buffer.concat([Buffer.from(field.texels), Buffer.from(field.surfaceTexels), Buffer.from(field.margins.buffer, field.margins.byteOffset, field.margins.byteLength)])),
          sampling: { ...field.frame, criterion: "armor", projection: "fixed-frontal" }, criterion: "armor", provenance: field.provenance } : null;
        if (sourceRecord) {
          const shell = new Map([...data.shells, ...ammunition.shells].map(shell => [shell.id, shell])).get(sourceRecord.ammo.id);
          sourceRecord.ammo = { ...sourceRecord.ammo, penetrationMm: shellPenetration(shell, sourceRecord.ammo.distanceM) };
        }
        portraits[id] = { vehicleId: id, sourceRecord, textureMaxEdge: 2048, ...views[0], views, captureVersion: version,
          samplesSha256: sourceRecord?.imageSHA256 ?? null, role, renderer: "current-native-materials-and-lighting", signature, marked: field.marked,
          detailAudit: rendered.detailAudit };
        delete failures[id]; completed++;
        await save();
        console.log(completed, id, views.map(v => v.bytes).join("/"), `${Math.round(performance.now() - started)}ms`);
      } catch (error) {
        delete portraits[id]; failures[id] = error.message.split("\n")[0]; console.error(id, failures[id]);
        completed++; await save();
      }
      // Release GPU textures and all decoded arrays between targets.
      await ready();
    }
    await page.close();
  }));
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
await writeFile(join(destination, "manifest.final.tmp"), JSON.stringify({ version, portraits, failures }, null, 2));
await rename(join(destination, "manifest.final.tmp"), join(destination, "manifest.json"));
console.log(JSON.stringify({ portraits: Object.keys(portraits).length, failures }));
if (Object.keys(failures).length) process.exitCode = 1;
