/** UI builds use an already published, pinned catalog; they do not compile game data. */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { prepareAppearance } from "./prepare-appearance.mjs";
import { validateBaseline } from "./catalog-baseline.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const baseline = validateBaseline(
  JSON.parse(await readFile(resolve(root, "data/catalog-baseline.json"), "utf8")),
);
const manifest =
  process.env.VITE_WT_RESEARCH_CATALOG_SOURCE === "preview" ||
  process.env.VITE_WT_CATALOG_SOURCE === "preview"
    ? JSON.parse(await readFile(resolve(root, "src/generated/manifest.json"), "utf8"))
    : structuredClone(baseline.manifest);
for (const entry of Object.values(manifest.countries))
  entry.remote = { commit: baseline.commit, path: "war-thunder/catalog/countries/" + entry.file };
await writeFile(
  resolve(root, "src/generated/frontend-catalog.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
await prepareAppearance(root);
console.log(
  `Frontend catalog: ${baseline.commit}; 10 external country resources; no raw-data compilation.`,
);
