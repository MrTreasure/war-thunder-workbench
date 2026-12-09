import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
export const COMMIT = "5359b9a676cdc6ac6b055a26423a4291d198210b";
export const GAME_VERSION = "2.62.0.27";
export const PARSER_VERSION = "datamine-loadouts-v1";
export const REPOSITORY = "gszabi99/War-Thunder-Datamine";
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
export const cacheRoot = resolve("artifacts/private-datamine-cache", COMMIT);
const inFlight = new Map();
let snapshotTreeDir = process.env.WT_DATAMINE_SNAPSHOT
  ? resolve(process.env.WT_DATAMINE_SNAPSHOT, "metadata")
  : null;
const snapshotTrees = new Map();
let snapshotRoot = process.env.WT_DATAMINE_SNAPSHOT
  ? resolve(process.env.WT_DATAMINE_SNAPSHOT)
  : null;
export function useSnapshot(directory, treeDirectory = null) {
  snapshotTreeDir = treeDirectory
    ? resolve(treeDirectory)
    : directory
      ? resolve(directory, "metadata")
      : null;
  snapshotTrees.clear();
  snapshotRoot = directory ? resolve(directory) : null;
  inFlight.clear();
}
async function snapshotTreeProof(path, body, url) {
  if (!snapshotTreeDir) return null;
  const topLevel = !path.includes("/");
  const prefix = topLevel ? "_root" : path.split("/")[0];
  let index = snapshotTrees.get(prefix);
  if (!index) {
    const root = JSON.parse(await readFile(resolve(snapshotTreeDir, "root.json"), "utf8"));
    if (
      root.sha !== COMMIT ||
      root.truncated ||
      root.url !== `https://api.github.com/repos/${REPOSITORY}/git/trees/${COMMIT}`
    )
      throw Object.assign(new Error("Unverified snapshot root tree"), { code: "INTEGRITY" });
    if (topLevel) {
      index = {
        sha: root.sha,
        files: new Map(root.tree.filter((e) => e.type === "blob").map((e) => [e.path, e])),
      };
    } else {
      const entry = root.tree.find((e) => e.path === prefix && e.type === "tree");
      if (!entry)
        throw Object.assign(new Error(`Snapshot tree namespace absent: ${prefix}`), {
          code: "INTEGRITY",
        });
      const subtree = JSON.parse(
        await readFile(resolve(snapshotTreeDir, `${prefix}.json`), "utf8"),
      );
      if (
        subtree.sha !== entry.sha ||
        subtree.truncated ||
        subtree.url !== `https://api.github.com/repos/${REPOSITORY}/git/trees/${entry.sha}`
      )
        throw Object.assign(new Error("Unverified snapshot subtree"), { code: "INTEGRITY" });
      index = {
        sha: entry.sha,
        files: new Map(subtree.tree.filter((e) => e.type === "blob").map((e) => [e.path, e])),
      };
    }
    snapshotTrees.set(prefix, index);
  }
  const expected = index.files.get(topLevel ? path : path.slice(prefix.length + 1));
  if (!expected)
    throw Object.assign(new Error(`Path absent from complete commit tree: ${path}`), {
      code: "SOURCE_ABSENT",
    });
  const gitBlobSha1 = createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
  if (expected.size !== body.length || expected.sha !== gitBlobSha1)
    throw Object.assign(new Error(`Snapshot Git blob mismatch: ${path}`), { code: "INTEGRITY" });
  return {
    repository: REPOSITORY,
    commit: COMMIT,
    path,
    url,
    checkedAt: new Date().toISOString(),
    bytes: body.length,
    sha256: sha256(body),
    gitBlobSha1,
    verification: "official-git-tree-blob",
    gitTreeSha1: index.sha,
    parserVersion: PARSER_VERSION,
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
  if (inFlight.has(path)) return inFlight.get(path);
  const job = acquire(path);
  inFlight.set(path, job);
  try {
    return await job;
  } catch (error) {
    if (inFlight.get(path) === job) inFlight.delete(path);
    throw error;
  }
}
async function acquire(path) {
  if (!/^[A-Za-z0-9_./-]+$/u.test(path) || path.startsWith("/") || path.includes(".."))
    throw new Error("Invalid source path");
  const file = resolve(cacheRoot, path);
  const url = `https://raw.githubusercontent.com/${REPOSITORY}/${COMMIT}/${path}`;
  try {
    const [body, proof] = await Promise.all([
      readFile(file),
      readFile(`${file}.source.json`, "utf8").then(JSON.parse),
    ]);
    if (
      proof.commit !== COMMIT ||
      proof.path !== path ||
      proof.url !== url ||
      proof.repository !== REPOSITORY ||
      proof.sha256 !== sha256(body) ||
      proof.bytes !== body.length ||
      !Number.isFinite(Date.parse(proof.checkedAt))
    )
      throw Object.assign(new Error(`Invalid cache proof: ${path}`), { code: "INTEGRITY" });
    return {
      body,
      data: path.endsWith(".blkx") ? JSON.parse(body) : null,
      proof: { ...proof, parserVersion: PARSER_VERSION, readAt: new Date().toISOString() },
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (snapshotRoot) {
      const snapshotFile = resolve(snapshotRoot, path);
      try {
        const body = await readFile(snapshotFile);
        const proof = snapshotTreeDir
          ? await snapshotTreeProof(path, body, url)
          : JSON.parse(await readFile(`${snapshotFile}.source.json`, "utf8"));
        const blobSha1 = createHash("sha1")
          .update(`blob ${body.length}\0`)
          .update(body)
          .digest("hex");
        if (
          proof.commit !== COMMIT ||
          proof.path !== path ||
          proof.url !== url ||
          proof.repository !== REPOSITORY ||
          proof.sha256 !== sha256(body) ||
          proof.bytes !== body.length ||
          !Number.isFinite(Date.parse(proof.checkedAt)) ||
          !proof.gitBlobSha1 ||
          proof.gitBlobSha1 !== blobSha1
        )
          throw Object.assign(new Error(`Unverified snapshot source: ${path}`), {
            code: "INTEGRITY",
          });
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, body, { mode: 0o600 });
        await writeFile(`${file}.source.json`, JSON.stringify(proof, null, 2) + "\n", {
          mode: 0o600,
        });
        return {
          body,
          data: path.endsWith(".blkx") ? JSON.parse(body) : null,
          proof: { ...proof, parserVersion: PARSER_VERSION, readAt: new Date().toISOString() },
        };
      } catch (snapshotError) {
        if (snapshotError.code !== "ENOENT") throw snapshotError;
      }
    }
    try {
      const missing = JSON.parse(await readFile(`${file}.missing.json`, "utf8"));
      if (
        missing.commit === COMMIT &&
        missing.path === path &&
        missing.status === 404 &&
        Number.isFinite(Date.parse(missing.checkedAt))
      ) {
        const failure = new Error(`HTTP 404 (recorded ${missing.checkedAt}): ${path}`);
        failure.status = 404;
        throw failure;
      }
    } catch (missingError) {
      if (missingError.status === 404) throw missingError;
      if (missingError.code !== "ENOENT") throw missingError;
    }
    const failure = new Error(`Offline source absent: ${path}`);
    failure.code = "ABSENT";
    throw failure;
  }
}

export async function importCosts(sourceCache = null, options = {}) {
  const path = "char.vromfs.bin_u/config/wpcost.blkx";
  try {
    return await readSource(path, { offline: true });
  } catch (e) {
    if (e.code !== "ABSENT") throw e;
  }
  if (!sourceCache) return readSource(path, options);
  const input = resolve(sourceCache, "costs.json");
  const cached = JSON.parse(await readFile(input, "utf8"));
  const body = Buffer.from(cached.text, "utf8");
  if (
    sha256(body) !== cached.sha256 ||
    !Number.isFinite(Date.parse(cached.checkedAt)) ||
    (cached.bytes != null && cached.bytes !== body.length)
  )
    throw new Error("Unverified cost cache");
  const file = resolve(cacheRoot, path);
  const proof = {
    repository: REPOSITORY,
    commit: COMMIT,
    path,
    url: `https://raw.githubusercontent.com/${REPOSITORY}/${COMMIT}/${path}`,
    checkedAt: cached.checkedAt,
    bytes: body.length,
    sha256: cached.sha256,
    parserVersion: PARSER_VERSION,
  };
  const data = JSON.parse(body);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body, { mode: 0o600 });
  await writeFile(`${file}.source.json`, JSON.stringify(proof, null, 2) + "\n", { mode: 0o600 });
  return { body, data, proof: { ...proof, readAt: new Date().toISOString() } };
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
          if ([403, 429].includes(e.status) || e.code === "INTEGRITY" || e instanceof SyntaxError)
            throw e;
          results[i] = { error: e.message, status: e.status, code: e.code };
        }
      }
    }),
  );
  return results;
}
