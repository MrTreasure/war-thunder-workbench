/** Render preview is separate from the independent wt production Worker. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--dry-run"))
  throw Error("Usage: pnpm run deploy:preview [--dry-run]");
const priceSource = process.env.VITE_WT_PRICE_SOURCE || "production";
if (!["production", "preview"].includes(priceSource))
  throw Error("VITE_WT_PRICE_SOURCE must be production or preview");
const env = {
  ...process.env,
  WT_DEPLOY_TARGET: "preview",
  WT_GAME_PROTECTION_CAPTURES: process.env.WT_GAME_PROTECTION_CAPTURES ||
    fileURLToPath(new URL("../artifacts/private-native-browser/reviewed-distribution-captures/", import.meta.url)),
  VITE_WT_CATALOG_SOURCE: "preview",
  VITE_WT_PRICE_SOURCE: priceSource,
  WT_SITE_URL: "https://wt.mrtreasure.cc/",
};
function run(args) {
  const result = spawnSync("pnpm", args, { cwd: root, stdio: "inherit", env });
  if (result.status !== 0) throw Error(`Preview command failed: pnpm ${args.join(" ")}`);
}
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
