import { readFile, writeFile, mkdir, rename, copyFile, lstat, mkdtemp, rm } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { protectionSourceVersion } from "./source-version.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const source = resolve(process.argv[2] ?? "artifacts/protection-analysis-candidate");
const manifestPath = process.argv[3] ?? `${source}-manifest.json`;
const reportPath = process.argv[4];
const stagingOptions = process.argv.slice(5);
const workingTreePreview = stagingOptions.includes("--working-tree-preview");
const assetsOnly = stagingOptions.includes("--assets-only");
if (stagingOptions.some(arg => !["--working-tree-preview", "--assets-only"].includes(arg))) throw Error("Unknown staging option");
if (!reportPath) throw Error("Usage: stage.mjs <built directory> <manifest> <private report path>");
const git = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
if (
  execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], {
    cwd: root,
    encoding: "utf8",
  }).trim()
  && !workingTreePreview
)
  throw Error("Stage from a clean Git version");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const site = JSON.parse(await readFile(join(root, "data/protection-site.json"), "utf8"));
const isolated = manifest.apiPrefix === site.previewApiPrefix;
if (workingTreePreview) {
  if (!isolated || JSON.stringify(manifest.sourceVersion) !== JSON.stringify(await protectionSourceVersion()))
    throw Error("Working tree staging requires an unchanged source-hashed isolated preview");
}
const entryName = isolated ? "analysis-preview.html" : "index.html";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
if (
  manifest.schema !== 1 ||
  manifest.accessRequired !== true ||
  (!isolated && manifest.apiPrefix !== site.apiPrefix) ||
  manifest.git !== git ||
  manifest.sourceDataSha256 !== sha(await readFile(join(root, "data/protection-analysis.json"))) ||
  manifest.nativeRegistrySha256 !== sha(await readFile(join(root, "data/protection-native-registry.json")))
)
  throw Error("Build does not match this version");
const parent = "/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees";
const target = join(dirname(parent), "war-thunder-analysis");
const parentHash = sha(await readFile(join(parent, "index.html")));
const files = [];
const names = new Set();
for (const entry of manifest.files) {
  if (
    names.has(entry.name) ||
    !(
      /^[a-z0-9-]+\.[a-f0-9]{16}\.(js|css|ttf|zip|wasm)$/.test(entry.name) || entry.name === "index.html"
      || /^resources\/native-[a-z0-9_-]+\.[a-f0-9]{16}\.bin$/.test(entry.name)
    )
  )
    throw Error("Invalid publication name");
  names.add(entry.name);
  const path = join(source, entry.name),
    bytes = await readFile(path);
  if (
    !(await lstat(path)).isFile() ||
    bytes.length !== entry.bytes ||
    sha(bytes) !== entry.sha256 ||
    bytes.length > 25 * 1024 * 1024
  )
    throw Error("Invalid build resource");
  if (entry.name !== "index.html" && !entry.sha256.startsWith(entry.name.split(".")[1]))
    throw Error("Filename hash mismatch");
  if (
    /\.(html|js|css)$/.test(entry.name) &&
    /-----BEGIN .*PRIVATE KEY-----|cfut_[A-Za-z0-9_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{24,}/.test(
      bytes.toString(),
    )
  )
    throw Error("Private content in build");
  files.push({ ...entry, path });
}
if (!names.has("index.html") || files.length < 4) throw Error("Incomplete build");
await mkdir(dirname(resolve(reportPath)), { recursive: true });
const temporary = await mkdtemp(join(dirname(resolve(reportPath)), "stage-"));
try {
  await mkdir(target, { recursive: true });
  for (const entry of files.sort(
    (a, b) => Number(a.name === "index.html") - Number(b.name === "index.html"),
  )) {
    if (assetsOnly && entry.name === "index.html") continue;
    const destination = entry.name.startsWith("resources/")
      ? join(parent, "protection-resources", entry.name.slice("resources/".length)) : join(target, entry.name === "index.html" ? entryName : entry.name);
    await mkdir(dirname(destination), { recursive: true });
    if (entry.name !== "index.html") {
      try {
        if (sha(await readFile(destination)) !== entry.sha256)
          throw Error("Immutable resource collision");
        continue;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    const staged = join(temporary, entry.name);
    await mkdir(dirname(staged), { recursive: true });
    await copyFile(entry.path, staged);
    await rename(staged, destination);
  }
  if (sha(await readFile(join(parent, "index.html"))) !== parentHash)
    throw Error("Parent entry changed during staging");
  await writeFile(
    reportPath,
    JSON.stringify(
      {
        git,
        sourceVersion: manifest.sourceVersion ?? null,
        parentHash,
        preview: isolated ? site.previewUrl : site.url,
        files: manifest.files,
        status: assetsOnly ? "immutable-assets-staged-entry-unchanged" : "staged-not-yet-published",
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
console.log(
  "Protection preview staged; publish the existing Render Worker with --skip-edge-verification.",
);
