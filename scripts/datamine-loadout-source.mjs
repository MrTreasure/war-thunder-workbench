import { createHash } from "node:crypto";
import { readFactSource } from "./datamine-facts-git.mjs";
export const COMMIT = "5359b9a676cdc6ac6b055a26423a4291d198210b";
export const GAME_VERSION = "2.62.0.27";
export const PARSER_VERSION = "datamine-loadouts-v1";
export const REPOSITORY = "gszabi99/War-Thunder-Datamine";
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
let repositoryPath = process.env.WT_DATAMINE_REPOSITORY;
let reader;
export function useRepository(directory) {
  if (!directory) throw new Error("Provide --repository or WT_DATAMINE_REPOSITORY.");
  repositoryPath = directory;
  reader = undefined;
}
// A reader belongs to one repository and one explicit pin, including in fixtures.
export function createSourceReader({ repositoryPath, commit = COMMIT }) {
  const inFlight = new Map();
  return async (path) => {
    if (!repositoryPath) throw new Error("Provide --repository or WT_DATAMINE_REPOSITORY.");
    if (inFlight.has(path)) return inFlight.get(path);
    const job = readFactSource({
      repositoryPath,
      commit,
      path,
      parserVersion: PARSER_VERSION,
    }).then(({ body, provenance }) => ({
      body,
      data: path.endsWith(".blkx") ? JSON.parse(body.toString("utf8")) : null,
      proof: { ...provenance, parserVersion: PARSER_VERSION, readAt: provenance.checkedAt },
    }));
    inFlight.set(path, job);
    try {
      return await job;
    } catch (error) {
      inFlight.delete(path);
      throw error;
    }
  };
}
export function normalizePath(path) {
  let result = (path.startsWith("aces.vromfs.bin_u/") ? path : `aces.vromfs.bin_u/${path}`)
    .toLowerCase()
    .replace(/\/+/gu, "/")
    .replace(/\.blk$/u, ".blkx");
  if (!/\.[^/]+$/u.test(result)) result += ".blkx";
  if (!/^[a-z0-9_./-]+$/u.test(result) || result.includes(".."))
    throw new Error(`Invalid path: ${path}`);
  return result;
}
export async function readSource(path) {
  reader ||= createSourceReader({ repositoryPath });
  return reader(path);
}
export async function importCosts() {
  return readSource("char.vromfs.bin_u/config/wpcost.blkx");
}
export async function pool(items, fn, concurrency = 12) {
  let next = 0;
  const results = [];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          results[i] = await fn(items[i], i);
        } catch (e) {
          if (e.code !== "SOURCE_ABSENT") throw e;
          results[i] = { error: e.message, status: e.status, code: e.code };
        }
      }
    }),
  );
  return results;
}

// Traverse only explicit weapon references from the models and presets already read at the pin.
export async function acquireWeapons(flightmodels) {
  const paths = new Set();
  function visit(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "blk" && typeof child === "string" && /^gamedata\/weapons\//iu.test(child))
        paths.add(normalizePath(child));
      else if (child && typeof child === "object") visit(child);
    }
  }
  for (const model of flightmodels) {
    visit(model?.WeaponSlots);
    visit(model?.commonWeapons);
    visit(model?.Weapon);
  }
  const sorted = [...paths].sort();
  console.log(`weapon configuration references: ${sorted.length}`);
  const assets = await pool(sorted, readSource, 8);
  return new Map(sorted.map((path, i) => [path, assets[i]]));
}
