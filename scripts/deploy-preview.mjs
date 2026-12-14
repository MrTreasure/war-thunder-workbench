/** Render preview is separate from the independent wt production Worker. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const previewStage = "/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees";
const replayPointer = resolve(root, "artifacts/private-replay-sandbox/render-browser-catalog.txt");
const replayRelease = process.env.WT_REPLAY_BROWSER_RELEASE_DIR;
const replayAssetName = /^replay-(catalog|runtime|decoder|decoder-source|dictionary)\.([a-f0-9]{16})\.(js|wasm|zip|txt)$/u;
const replayFiles = replayRelease ? readdirSync(replayRelease) : [];
const replayAssetTypes = new Map([["catalog", "js"], ["runtime", "js"], ["decoder", "wasm"], ["decoder-source", "zip"], ["dictionary", "txt"]]);
if (replayRelease && (replayFiles.length !== replayAssetTypes.size || new Set(replayFiles.map(file => {
  const match = replayAssetName.exec(file);
  if (!match || replayAssetTypes.get(match[1]) !== match[3]) throw Error(`Unexpected browser replay file: ${file}`);
  const bytes = readFileSync(resolve(replayRelease, file));
  if (createHash("sha256").update(bytes).digest("hex").slice(0, 16) !== match[2]) throw Error(`Invalid browser replay hash: ${file}`);
  return match[1];
})).size !== replayAssetTypes.size)) throw Error("Incomplete browser replay release");
const replayCatalog = replayFiles.find(file => file.startsWith("replay-catalog.")) ??
  (existsSync(replayPointer) ? readFileSync(replayPointer, "utf8").trim() : "");
if (replayCatalog && (!/^replay-catalog\.[a-f0-9]{16}\.js$/u.test(replayCatalog) ||
  (!replayRelease && !existsSync(resolve(previewStage, "assets", replayCatalog))))) throw Error("Missing published browser replay catalogue");
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--dry-run"))
  throw Error("Usage: pnpm run deploy:preview [--dry-run]");
const priceSource = process.env.VITE_WT_PRICE_SOURCE || "production";
if (!["production", "preview"].includes(priceSource))
  throw Error("VITE_WT_PRICE_SOURCE must be production or preview");
function readValuationPreviewTotal() {
  const result = spawnSync("docker", [
    "exec", "postgres", "psql", "-XqAtw", "-U", "wt_stats", "-d", "war_thunder_stats",
    "-v", "ON_ERROR_STOP=1", "-c", "BEGIN READ ONLY",
    "-c", "SELECT count(*) FROM wt_valuation_board_candidates e JOIN wt_valuation_publications p ON p.id=e.publication_id AND p.actor=e.actor",
    "-c", "ROLLBACK",
  ], { encoding: "utf8", timeout: 5000 });
  const total = result.stdout?.trim();
  if (result.status === 0 && total && /^\d+$/.test(total)) return total;
  console.warn("Valuation preview count not available; the page will use the board API.");
  return "";
}
const env = {
  ...process.env,
  WT_DEPLOY_TARGET: "preview",
  VITE_WT_CATALOG_SOURCE: "preview",
  VITE_WT_VALUATION_PREVIEW_TOTAL: readValuationPreviewTotal(),
  VITE_WT_PROTECTION_PREVIEW: "1",
  VITE_WT_MAP_REGISTERED_PREVIEW: "1",
  VITE_WT_PRICE_SOURCE: priceSource,
  VITE_WT_REPLAY_BROWSER_CATALOG: replayCatalog,
  WT_SITE_URL: "https://wt.mrtreasure.cc/",
};
function run(args) {
  const result = spawnSync("pnpm", args, { cwd: root, stdio: "inherit", env });
  if (result.status !== 0) throw Error(`Preview command failed: pnpm ${args.join(" ")}`);
}
run(["run", "catalog:hydrate"]);
run(["exec", "node", "previews/cas-training/generate.mjs"]);
run(["exec", "node", "previews/cas-training/check.mjs"]);
run(["exec", "node", "--test", "previews/cas-training/tactics.test.mjs"]);
run(["exec", "python3", "previews/cas-training/package.py"]);
run(["exec", "node", "previews/air-training/generate.mjs"]);
run(["exec", "node", "previews/air-training/check.mjs"]);
run(["exec", "node", "--test", "previews/air-training/state.test.mjs"]);
run(["exec", "python3", "previews/air-training/package.py"]);
run(["exec", "node", "docs/tank-weakpoints-preview/build.mjs"]);
run(["run", "check"]);
run(["run", "build"]);
run(["exec", "node", "scripts/build-preview-catalog.mjs"]);
run(["exec", "node", "scripts/stage-weakpoints-preview.mjs"]);
if (args.includes("--dry-run")) {
  console.log(
    "Preview checked; no upload. Target: https://render.mrtreasure.cc/war-thunder-trees/",
  );
} else {
  for (const file of replayFiles) {
    const destination = resolve(previewStage, "assets", file);
    if (existsSync(destination)) continue;
    const temporary = `${destination}.${process.pid}.next`;
    writeFileSync(temporary, readFileSync(resolve(replayRelease, file)), { mode: 0o644, flag: "wx" });
    renameSync(temporary, destination);
  }
  run(["exec", "python3", "previews/cas-training/package.py", "--stage"]);
  run(["exec", "python3", "previews/air-training/package.py", "--stage"]);
  run(["run", "publish"]);
  const heatmapEntry = resolve(previewStage, "heatmap-preview.html");
  writeFileSync(`${heatmapEntry}.next`, readFileSync(resolve(root, "dist/index.html")), { mode: 0o644 });
  renameSync(`${heatmapEntry}.next`, heatmapEntry);
  run(["exec", "node", "scripts/stage-weakpoints-preview.mjs", previewStage]);
  run([
    "--dir",
    "/vol1/1000/workspace/cloudflare-sites",
    "run",
    "publish:render",
    "--skip-edge-verification",
  ]);
  if (replayRelease) writeFileSync(replayPointer, replayCatalog + "\n", { mode: 0o600 });
  console.log("Render preview deployed: https://render.mrtreasure.cc/war-thunder-trees/");
}
