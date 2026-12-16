/** Incremental official devblog wallpaper collection. Never downloads image bytes. */
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parseHTML } from "linkedom";
import { parseArgs } from "node:util";
const { values } = parseArgs({
  options: {
    "update-id": { type: "string" },
    "update-title": { type: "string" },
    version: { type: "string" },
  },
});
if (!values["update-id"] || !values["update-title"])
  throw Error(
    "Usage: node scripts/refresh-current-wallpapers.mjs --update-id <id> --update-title <版本中文名> [--version <version>]",
  );
const directory = `artifacts/wallpaper-refresh-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
await mkdir(directory, { recursive: true });
const sha = (body) => createHash("sha256").update(body).digest("hex");
let nextRequest = 0;
async function page(url) {
  const path = `${directory}/${sha(url)}.html`;
  try {
    if (Date.now() - (await stat(path)).mtimeMs < 6 * 3600000) return await readFile(path, "utf8");
  } catch {}
  if (Date.now() < nextRequest)
    await new Promise((resolve) => setTimeout(resolve, nextRequest - Date.now()));
  const result = spawnSync(
    "curl",
    [
      "--disable",
      "--silent",
      "--show-error",
      "--max-time",
      "35",
      "--max-filesize",
      "8000000",
      "--write-out",
      "\n__STATUS__%{http_code}",
      url,
    ],
    { encoding: "utf8", maxBuffer: 8500000 },
  );
  nextRequest = Date.now() + 6000 + Math.random() * 4000;
  const status = result.stdout?.match(/\n__STATUS__(\d+)$/);
  if (
    result.status !== 0 ||
    status?.[1] !== "200" ||
    /cf-chl-|captcha-container|Just a moment\.\.\./i.test(result.stdout)
  )
    throw Error(`Official collection stopped: ${url} (${status?.[1]})`);
  const body = result.stdout.slice(0, status.index);
  await writeFile(path, body);
  return body;
}
const catalogPath = "data/wallpaper-catalog.json",
  catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const known = new Set(catalog.backgrounds.map((row) => row.sourcePage)),
  candidates = new Set();
for (const url of ["https://warthunder.com/en/news/", "https://warthunder.com/en/news/page/2/"]) {
  const { document } = parseHTML(await page(url));
  for (const anchor of document.querySelectorAll("a[href]")) {
    const link = new URL(anchor.getAttribute("href"), url);
    link.search = "";
    link.hash = "";
    const href = link.href.replace(/\/$/, "");
    if (/\/en\/news\/\d+-(?:development-|meet-)/.test(href) && !known.has(href))
      candidates.add(href);
  }
}
const added = [],
  evidence = [];
const groupKey = (url) =>
  new URL(url).pathname.replace(/\d{3,5}x\d{3,5}_?/g, "").replace(/_[a-f0-9]{32}(?=\.)/g, "");
for (const url of candidates) {
  const body = await page(url),
    { document } = parseHTML(body);
  const article = document.querySelector("section.article,.article");
  if (!article) throw Error(`Article schema changed: ${url}`);
  const title = document.querySelector(".content__title,h1")?.textContent.trim();
  const groups = new Map(),
    checkedAt = new Date().toISOString();
  for (const a of article.querySelectorAll("a[href]")) {
    const source = new URL(a.getAttribute("href"), url).href;
    if (
      !/^https:\/\/staticfiles\.warthunder\.com\/upload\/image\/0_Wallpaper_Renders\/.+\.(?:jpg|png|webp)$/i.test(
        source,
      )
    )
      continue;
    const size = source.match(/\/(\d{3,5})x(\d{3,5})_/);
    if (!size) continue;
    const key = groupKey(source),
      variants = groups.get(key) || [];
    if (!variants.some((v) => v.url === source))
      variants.push({ url: source, width: Number(size[1]), height: Number(size[2]) });
    groups.set(key, variants);
  }
  evidence.push({
    url,
    title,
    checkedAt,
    bytes: Buffer.byteLength(body),
    sha256: sha(body),
    wallpapers: groups.size,
  });
  for (const variants of groups.values()) {
    if (catalog.backgrounds.some((row) => groupKey(row.source) === groupKey(variants[0].url)))
      continue;
    variants.sort((a, b) => a.width - b.width);
    const preferred = variants.find((v) => v.width === 1920) || variants[0];
    const row = {
      id: "bg-" + sha(preferred.url).slice(0, 10),
      title: title.replace(/\s+-\s+.*$/, ""),
      category: "mixed",
      era: "unknown",
      source: preferred.url,
      thumbnail: preferred.url,
      sourcePage: url,
      sourcePageSha256: sha(body),
      checkedAt,
      update: {
        id: values["update-id"],
        title: values["update-title"],
        version: values.version || null,
        announcedAt: null,
        sourcePage: url,
      },
      variants,
      width: preferred.width,
      height: preferred.height,
      sourceBasis:
        "Explicit official devblog wallpaper download links; release assigned explicitly by the maintainer",
    };
    added.push(row);
  }
  console.log(JSON.stringify({ title, wallpapers: groups.size }));
}
catalog.backgrounds.unshift(...added);
catalog.incrementalChecks ??= [];
catalog.incrementalChecks.push({
  checkedAt: new Date().toISOString(),
  pages: evidence,
  added: added.map((row) => row.id),
});
await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
await writeFile(
  `${directory}/report.json`,
  JSON.stringify({ added, evidence, total: catalog.backgrounds.length }, null, 2) + "\n",
);
console.log(JSON.stringify({ added: added.length, total: catalog.backgrounds.length }));
