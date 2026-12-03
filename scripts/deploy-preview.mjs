/** Render preview is separate from the independent wt production Worker. */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--dry-run"))
  throw Error("Usage: pnpm run deploy:preview [--dry-run]");
const privateAssets = new URL("../artifacts/private-native-browser/", import.meta.url);
const localSupplement = fileURLToPath(new URL("distribution-supplement/", privateAssets));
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
  WT_GAME_PROTECTION_CAPTURES: process.env.WT_GAME_PROTECTION_CAPTURES ||
    fileURLToPath(new URL("reviewed-distribution-captures/", privateAssets)),
  WT_GREEN_RECONSTRUCTION: process.env.WT_GREEN_RECONSTRUCTION || fileURLToPath(new URL("green-reconstruction-expanded/", privateAssets)),
  WT_DISTRIBUTION_PORTRAITS: process.env.WT_DISTRIBUTION_PORTRAITS || fileURLToPath(new URL("distribution-portraits/", privateAssets)),
  WT_GREEN_RECONSTRUCTION_PUBLIC_BASE: process.env.WT_GREEN_RECONSTRUCTION_PUBLIC_BASE || "https://render.mrtreasure.cc/war-thunder-trees/",
  WT_GREEN_DISTRIBUTION_SUPPLEMENT: process.env.WT_GREEN_DISTRIBUTION_SUPPLEMENT || (existsSync(localSupplement) ? localSupplement : ""),
  VITE_WT_CATALOG_SOURCE: "preview",
  VITE_WT_VALUATION_PREVIEW_TOTAL: readValuationPreviewTotal(),
  VITE_WT_PROTECTION_PREVIEW: "1",
  VITE_WT_PRICE_SOURCE: priceSource,
  WT_SITE_URL: "https://wt.mrtreasure.cc/",
};
function run(args) {
  const result = spawnSync("pnpm", args, { cwd: root, stdio: "inherit", env });
  if (result.status !== 0) throw Error(`Preview command failed: pnpm ${args.join(" ")}`);
}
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
  run(["exec", "python3", "previews/cas-training/package.py", "--stage"]);
  run(["exec", "python3", "previews/air-training/package.py", "--stage"]);
  run(["run", "publish"]);
  run(["exec", "node", "scripts/stage-weakpoints-preview.mjs", "/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees"]);
  run([
    "--dir",
    "/vol1/1000/workspace/cloudflare-sites",
    "run",
    "publish:render",
    "--skip-edge-verification",
  ]);
  console.log("Render preview deployed: https://render.mrtreasure.cc/war-thunder-trees/");
}
