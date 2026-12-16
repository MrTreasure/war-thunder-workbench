import { compactEvidence } from "./catalog-optimization.mjs";
/** Optional data-maintenance inputs. Frontend builds never hydrate these files. */
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
export const sourceNames = [
  "trees.json",
  "research.json",
  "purchases.json",
  "localization.json",
  "modifications.json",
  "modification-presentation.json",
  "modification-tiers.json",
  "vehicle-details.json",
];
function compactSource(name, body) {
  if (!["trees.json", "localization.json"].includes(name)) return body;
  const doc = JSON.parse(body);
  if (!doc.datamineNormalization) return body;
  return JSON.stringify(compactEvidence(doc), null, 2) + "\n";
}
const sha = (body) => createHash("sha256").update(body).digest("hex");
const lockPath = resolve(root, "data/catalog-build-source.json");
async function atomic(path, body) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path + ".next", body);
  await rename(path + ".next", path);
}
export function validateSourceLock(lock) {
  if (
    lock.schemaVersion !== 1 ||
    !/^[a-f0-9]{40}$/.test(lock.sourceCommit) ||
    !/^[a-f0-9]{64}$/.test(lock.sha256) ||
    !Number.isSafeInteger(lock.bytes) ||
    lock.bytes < 1 ||
    lock.bytes > 25 * 1024 * 1024 ||
    lock.path !== `catalog-build/v1/catalog-build.${lock.sha256.slice(0, 16)}.js` ||
    JSON.stringify(Object.keys(lock.files).sort()) !== JSON.stringify([...sourceNames].sort())
  )
    throw Error("Invalid catalog build-source lock");
  for (const proof of Object.values(lock.files))
    if (
      !/^[a-f0-9]{64}$/.test(proof.sha256) ||
      !Number.isSafeInteger(proof.bytes) ||
      proof.bytes < 1 ||
      proof.bytes > 64 * 1024 * 1024
    )
      throw Error("Invalid catalog source file proof");
  return lock;
}
export function decodeSource(body, lock) {
  validateSourceLock(lock);
  if (body.length !== lock.bytes || sha(body) !== lock.sha256)
    throw Error("Catalog source resource hash mismatch");
  const match = /^export default ("[A-Za-z0-9+/=]+");\n$/.exec(body.toString("utf8"));
  if (!match) throw Error("Invalid catalog source transport");
  const files = JSON.parse(
    gunzipSync(Buffer.from(JSON.parse(match[1]), "base64"), {
      maxOutputLength: 128 * 1024 * 1024,
    }),
  );
  if (JSON.stringify(Object.keys(files).sort()) !== JSON.stringify([...sourceNames].sort()))
    throw Error("Unexpected files in catalog source");
  for (const [name, proof] of Object.entries(lock.files)) {
    if (
      typeof files[name] !== "string" ||
      Buffer.byteLength(files[name]) !== proof.bytes ||
      sha(files[name]) !== proof.sha256
    )
      throw Error("Catalog source file hash mismatch: " + name);
    JSON.parse(files[name]);
  }
  return files;
}
export async function hydrateCatalogSource({ directory = root, fetchSource = fetch } = {}) {
  const lock = validateSourceLock(
    JSON.parse(await readFile(resolve(directory, "data/catalog-build-source.json"), "utf8")),
  );
  const missing = [];
  for (const name of sourceNames) {
    try {
      JSON.parse(await readFile(resolve(directory, "data", name), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      missing.push(name);
    }
  }
  if (!missing.length) return;
  const cache = resolve(directory, "artifacts/catalog-source", lock.sha256 + ".js");
  let body;
  try {
    body = await readFile(cache);
    decodeSource(body, lock);
  } catch {
    const url = "https://assets.mrtreasure.cc/war-thunder/" + lock.path;
    const response = await fetchSource(url, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw Error("Catalog build-source unavailable: HTTP " + response.status);
    if (Number(response.headers.get("content-length")) > lock.bytes)
      throw Error("Catalog source exceeds its locked size");
    const reader = response.body.getReader(),
      chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > lock.bytes) {
        await reader.cancel();
        throw Error("Catalog source exceeds its locked size");
      }
      chunks.push(value);
    }
    body = Buffer.concat(chunks);
    decodeSource(body, lock);
    await atomic(cache, body);
  }
  const files = decodeSource(body, lock);
  // Preserve locally edited candidate inputs. Hydration only restores missing files.
  for (const name of missing)
    await atomic(resolve(directory, "data", name), compactSource(name, files[name]));
  console.log(
    `Restored ${missing.length} verified data-maintenance inputs (excluded from frontend source).`,
  );
}
export async function exportCatalogSource({ sourceCommit } = {}) {
  sourceCommit ||= execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw Error("Invalid catalog source commit");
  const files = {},
    proofs = {};
  for (const name of sourceNames) {
    const body = compactSource(name, await readFile(resolve(root, "data", name), "utf8"));
    JSON.parse(body);
    files[name] = body;
    proofs[name] = { bytes: Buffer.byteLength(body), sha256: sha(body) };
  }
  const zipped = gzipSync(JSON.stringify(files), { level: 9 });
  const body = Buffer.from(`export default ${JSON.stringify(zipped.toString("base64"))};\n`);
  const lock = {
    schemaVersion: 1,
    sourceCommit,
    sha256: sha(body),
    bytes: body.length,
    path: `catalog-build/v1/catalog-build.${sha(body).slice(0, 16)}.js`,
    files: proofs,
  };
  decodeSource(body, lock);
  await atomic(resolve(root, "artifacts/catalog-source-upload", lock.path), body);
  await atomic(resolve(root, "artifacts/catalog-source", lock.sha256 + ".js"), body);
  await atomic(lockPath, JSON.stringify(lock, null, 2) + "\n");
  console.log(
    `Prepared ${sourceNames.length} canonical inputs: ${body.length} bytes; publish resource before committing lock.`,
  );
}
export async function cleanCatalogSource({ directory = root } = {}) {
  const lock = validateSourceLock(
    JSON.parse(await readFile(resolve(directory, "data/catalog-build-source.json"), "utf8")),
  );
  const existing = [];
  for (const name of sourceNames) {
    try {
      const body = await readFile(resolve(directory, "data", name));
      if (sha(body) !== lock.files[name].sha256) {
        const archived = await readFile(
          resolve(directory, "artifacts/catalog-source", lock.sha256 + ".js"),
        ).catch(() => null);
        if (!archived || sha(compactSource(name, decodeSource(archived, lock)[name])) !== sha(body))
          throw Error("Refusing to remove edited catalog input: " + name);
      }
      existing.push(name);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  for (const name of existing) await rm(resolve(directory, "data", name));
  for (const path of [
    "data/generated/catalog.json",
    "data/generated/countries",
    "src/generated/countries",
    "src/generated/country-modules.ts",
    "artifacts/catalog-source",
    "artifacts/catalog-source-upload",
  ])
    await rm(resolve(directory, path), { recursive: true, force: true });
  console.log(
    `Removed ${existing.length} unchanged maintenance inputs and their generated/cache files.`,
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "export") await exportCatalogSource({ sourceCommit: process.argv[3] });
  else if (process.argv[2] === "hydrate") await hydrateCatalogSource();
  else if (process.argv[2] === "clean") await cleanCatalogSource();
  else throw Error("Usage: node scripts/catalog-source.mjs hydrate|export|clean");
}
