/** Build only the public history exhibit; private research never enters the upload. */
import { readFile, writeFile, mkdir, copyFile, stat, rename, chmod } from "node:fs/promises";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--out")) throw Error("Usage: build-tank-history-preview.mjs [--out <directory>]");
const out = resolve(root, args[1] || "artifacts/tank-history-preview/dist");
if (!out.includes("/artifacts/") && !out.startsWith("/vol1/1000/appdata/")) throw Error("Output must be an isolated artifact directory");
const source = resolve(root, "docs/tank-history-preview");
const catalog = JSON.parse(await readFile(resolve(root, "data/vehicle-history-preview.json"), "utf8"));
const sha = (body) => createHash("sha256").update(body).digest("hex");
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const expected = catalog.reviewedCounts;
if (!expected || !Number.isInteger(expected.photos) || !Number.isInteger(expected.descriptions) || expected.photos < 1 || expected.photos > 500 || expected.descriptions < 1 || expected.descriptions > 500 || catalog.descriptions.length !== expected.descriptions || catalog.photos.length !== expected.photos) throw Error("History contents differ from the reviewed counts");
const ids = new Set(catalog.descriptions.map((item) => item.id));
if (ids.size !== expected.descriptions || new Set(catalog.photos.map((item) => item.id)).size !== expected.photos) throw Error("Duplicate identities");
for (const entry of catalog.descriptions) {
  if (!entry.summary || !catalog.countries[entry.country] || !entry.source.includes(catalog.sourceCommit)) throw Error("Invalid description: " + entry.title);
}
const published = [];
const put = async (path, body) => {
  await mkdir(dirname(resolve(out, path)), { recursive: true, mode: 0o755 });
  await writeFile(resolve(out, path), body, { mode: 0o644 });
  published.push({ path, bytes: body.length, sha256: sha(body) });
};
const publicPhotos = [];
for (const photo of catalog.photos) {
  if (!/^[a-z0-9_-]+\.(jpg|png)$/.test(photo.file) || !catalog.countries[photo.country]) throw Error("Invalid photograph metadata");
  if (photo.branch && !["ground", "aviation"].includes(photo.branch)) throw Error("Invalid photograph branch");
  const body = await readFile(resolve(source, "photos", photo.file));
  const extension = extname(photo.file);
  const signatureMatches = extension === ".jpg" ? body[0] === 255 && body[1] === 216 && body[2] === 255 : body.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (body.length !== photo.bytes || sha(body) !== photo.sha256 || body.length > 2_000_000 || !signatureMatches) throw Error("Unverified photo: " + photo.file);
  if (photo.descriptionId && !ids.has(photo.descriptionId)) throw Error("Missing linked description");
  for (const url of [photo.articleSource, photo.photoSource]) if (new URL(url).protocol !== "https:") throw Error("HTTPS source required");
  const path = `assets/history-${photo.id}.${photo.sha256.slice(0, 16)}${extension}`;
  await put(path, body);
  const { id, title, country, caption, identity, articleSource, photoSource, license, credit, descriptionId } = photo;
  publicPhotos.push({ id, title, country, branch: photo.branch || "ground", caption, identity, articleSource, photoSource, license, credit, descriptionId, aliases: photo.aliases || "", src: "../" + path });
}
const payload = { title: catalog.title, countries: catalog.countries, descriptions: catalog.descriptions, photos: publicPhotos };
const javascript = await build({ entryPoints: [resolve(source, "preview.js")], outfile: "history.js", bundle: true, minify: true, format: "esm", platform: "browser", target: "es2022", write: false, legalComments: "none", plugins: [{ name: "reviewed-history-catalog", setup(plugin) { plugin.onResolve({ filter: /^history-catalog$/ }, () => ({ path: "catalog", namespace: "history" })); plugin.onLoad({ filter: /.*/, namespace: "history" }, () => ({ contents: JSON.stringify(payload), loader: "json" })); } }] });
const js = javascript.outputFiles[0].contents;
const css = await readFile(resolve(source, "style.css"));
const jsPath = `assets/tank-history.${sha(js).slice(0, 16)}.js`;
const cssPath = `assets/tank-history.${sha(css).slice(0, 16)}.css`;
await put(jsPath, js);
await put(cssPath, css);
const descriptionById = new Map(catalog.descriptions.map((entry) => [entry.id, entry]));
const initial = publicPhotos.map((photo) => `<article class="archive-card"><a class="photo-button" href="${esc(photo.src)}" data-photo="${esc(photo.id)}" aria-label="放大${esc(photo.title)}的历史照片"><img src="${esc(photo.src)}" alt="${esc(photo.title)}：${esc(photo.caption)}" loading="lazy" decoding="async" width="640" height="420"><span class="zoom-mark">放大照片</span></a><div class="card-copy"><p class="country-label">${esc(catalog.countries[photo.country])}</p><h2>${esc(photo.title)}</h2><p class="card-summary">${esc(descriptionById.get(photo.descriptionId)?.summary || photo.caption)}</p>${photo.credit ? `<p class="photo-credit">${esc(photo.credit)}</p>` : ""}<div class="card-actions"><button data-photo="${esc(photo.id)}">照片与介绍</button><a href="${esc(photo.photoSource)}" target="_blank" rel="noopener noreferrer">图片来源</a></div></div></article>`).join("");
let html = await readFile(resolve(source, "index.html"), "utf8");
const cover = publicPhotos.find((photo) => photo.id === "m18-hellcat-wiesloch-19450401");
const replacements = { CSS: "../" + cssPath, JS: "../" + jsPath, COVER: cover.src, INITIAL: initial, PHOTO_COUNT: String(expected.photos), DESCRIPTION_COUNT: String(expected.descriptions), COUNTRIES: Object.entries(catalog.countries).map(([value, label]) => `<option value="${esc(value)}"${value === "all" ? " selected" : ""}>${esc(label)}</option>`).join("") };
html = html.replace(/@@([A-Z_]+)@@/g, (_, key) => { if (!(key in replacements)) throw Error("Unknown HTML token"); return replacements[key]; });
if (/@@|artifacts\/|private-|\/vol1\/|\/home\/|-----BEGIN .*PRIVATE KEY/.test(html + new TextDecoder().decode(js))) throw Error("Private or unfinished content in output");
if ((html.match(/class="archive-card"/g) || []).length !== expected.photos) throw Error("Incomplete initial exhibit");
await put("tank-history/index.html", Buffer.from(html));
for (const file of published) if (file.path.endsWith(".json")) throw Error("Do not publish standalone source JSON");
const report = { builtAt: new Date().toISOString(), url: "https://render.mrtreasure.cc/war-thunder-trees/tank-history/", photos: publicPhotos.length, descriptions: ids.size, files: published };
await mkdir(dirname(out), { recursive: true });
await writeFile(resolve(dirname(out), "build-report.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ok: true, files: published.length, photos: report.photos, descriptions: report.descriptions, bytes: published.reduce((n, file) => n + file.bytes, 0), output: out }));

// This exact allowlist is reusable by the scoped stager; it never includes source.
export async function stagePreview(targetRoot) {
  const parent = resolve(targetRoot, "index.html");
  const parentHash = sha(await readFile(parent));
  const historyEntry = resolve(targetRoot, "tank-history/index.html");
  let previous = null;
  try { previous = await readFile(historyEntry); } catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const file of [...published].sort((a, b) => Number(a.path.endsWith(".html")) - Number(b.path.endsWith(".html")))) {
    const target = resolve(targetRoot, file.path);
    await mkdir(dirname(target), { recursive: true, mode: 0o755 });
    if (!file.path.endsWith(".html")) {
      try { if (sha(await readFile(target)) !== file.sha256) throw Error("Immutable asset collision"); continue; } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    const destination = file.path.endsWith(".html") ? target + ".next" : target;
    await copyFile(resolve(out, file.path), destination);
    await chmod(destination, 0o644);
    if (destination !== target) await rename(destination, target);
    if ((await stat(target)).size !== file.bytes || sha(await readFile(target)) !== file.sha256) throw Error("Staging verification failed");
  }
  if (sha(await readFile(parent)) !== parentHash) throw Error("Parent workbench entry changed");
  return { parentHash, previous, historyEntry };
}
