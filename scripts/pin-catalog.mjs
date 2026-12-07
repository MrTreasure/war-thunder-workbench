/** Pin a verified publication without changing the live research-catalog pointer. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBaseline } from "./catalog-baseline.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const pointer = JSON.parse(await readFile(process.argv[2], "utf8"));
if (
  pointer.repository !== "MrTreasure/oss-files" ||
  pointer.manifest?.path !== "war-thunder/catalog/manifest.js"
)
  throw Error("Unexpected catalog publication");
const manifest = JSON.parse(await readFile(resolve(root, "src/generated/manifest.json"), "utf8"));
for (const entry of Object.values(manifest.countries)) delete entry.remote;
const baseline = validateBaseline({
  schemaVersion: 1,
  commit: pointer.commit,
  manifestBytes: pointer.manifest.bytes,
  manifestSha256: pointer.manifest.sha256,
  manifest,
});
await writeFile(
  resolve(root, "data/catalog-baseline.json"),
  JSON.stringify(baseline, null, 2) + "\n",
);
console.log("Pinned catalog baseline " + baseline.commit);
