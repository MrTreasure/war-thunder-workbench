import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

export const datamineRepository = "gszabi99/War-Thunder-Datamine";
const execute = promisify(execFile);
let previousRequest = 0;
let pending = Promise.resolve();
let accessFailure = null;
const checksum = (body) => createHash("sha256").update(body).digest("hex");

export function validateDatamineCommit(commit) {
  if (typeof commit !== "string" || !/^[a-f0-9]{40}$/u.test(commit))
    throw new Error("Provide an explicit full Datamine commit SHA.");
  return commit;
}

function sourcePath(path) {
  if (
    typeof path !== "string" ||
    path.length > 240 ||
    !/^[A-Za-z0-9_./-]+$/u.test(path) ||
    path.startsWith("/") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("Invalid Datamine source path.");
  return path;
}

function proxyArguments(proxy) {
  if (!proxy) return ["--noproxy", "*"];
  const url = new URL(proxy);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Datamine proxy must be a local HTTP proxy without credentials.");
  return ["--proxy", url.href, "--noproxy", ""];
}

export async function fetchDatamineSource(path, options = {}) {
  const commit = validateDatamineCommit(options.commit);
  sourcePath(path);
  const parserVersion = options.parserVersion || "datamine-source-v1";
  const cacheRoot =
    options.cacheDir || process.env.WT_DATAMINE_CACHE_DIR || "artifacts/private-datamine-cache";
  const cache = resolve(cacheRoot, commit, path);
  const metadata = `${cache}.source.json`;
  const url = options.directory
    ? `https://api.github.com/repos/${datamineRepository}/contents/${sourcePath(options.directory)}?ref=${commit}`
    : `https://raw.githubusercontent.com/${datamineRepository}/${commit}/${path}`;
  // A snapshot importer supplies the same sidecar proofs after official Git-tree validation.
  // Never accept bare mirror/archive files, or replace a corrupt local proof with a network fetch.
  const snapshotRoot = options.snapshotCacheDir || process.env.WT_DATAMINE_SNAPSHOT_CACHE;
  for (const localRoot of [...new Set([snapshotRoot, cacheRoot].filter(Boolean))]) {
    try {
      const localPath = resolve(localRoot, commit, path);
      const [body, source] = await Promise.all([
        readFile(localPath),
        readFile(`${localPath}.source.json`, "utf8").then(JSON.parse),
      ]);
      const blobSha1 = createHash("sha1")
        .update(`blob ${body.length}\0`)
        .update(body)
        .digest("hex");
      if (
        source.repository !== datamineRepository ||
        source.commit !== commit ||
        source.path !== path ||
        source.url !== url ||
        source.bytes !== body.length ||
        source.sha256 !== checksum(body) ||
        !Number.isFinite(Date.parse(source.checkedAt)) ||
        (source.gitBlobSha1 && source.gitBlobSha1 !== blobSha1)
      )
        throw new Error(`Datamine cache integrity mismatch: ${path}`);
      return { body, source: { ...source, parserVersion, readAt: new Date().toISOString() } };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (options.offline) throw new Error(`Verified offline Datamine source unavailable: ${path}`);
  const request = pending.then(async () => {
    if (accessFailure) throw accessFailure;
    const delay = Math.max(0, 750 - (Date.now() - previousRequest));
    if (delay) await new Promise((done) => setTimeout(done, delay));
    previousRequest = Date.now();
    await mkdir(dirname(cache), { recursive: true, mode: 0o700 });
    const temporary = `${cache}.${process.pid}.${Date.now()}.next`;
    try {
      const result = await execute(
        "curl",
        [
          "-q",
          "--silent",
          "--show-error",
          "--location",
          "--max-redirs",
          "2",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "--connect-timeout",
          "8",
          "--max-time",
          "35",
          "--max-filesize",
          "40000000",
          ...proxyArguments(options.proxy || process.env.WT_DATAMINE_PROXY),
          "--output",
          temporary,
          "--write-out",
          "%{http_code}",
          url,
        ],
        { maxBuffer: 16384, timeout: 40000 },
      );
      const status = Number(result.stdout.trim());
      if (status !== 200) {
        const error = new Error(`Datamine source HTTP ${status}: ${path}`);
        error.status = status;
        error.statusCode = status;
        if (status === 403 || status === 429) accessFailure = error;
        throw error;
      }
      const body = await readFile(temporary);
      if (!body.length || body.length > 40000000)
        throw new Error(`Invalid Datamine source size: ${path}`);
      const source = {
        repository: datamineRepository,
        commit,
        path,
        url,
        checkedAt: new Date().toISOString(),
        bytes: body.length,
        sha256: checksum(body),
        parserVersion,
      };
      await rename(temporary, cache);
      await writeFile(metadata, JSON.stringify(source, null, 2) + "\n", { mode: 0o600 });
      return { body, source: { ...source, readAt: new Date().toISOString() } };
    } finally {
      await rm(temporary, { force: true });
    }
  });
  pending = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

export async function fetchDatamineJSON(path, options = {}) {
  const { body, source } = await fetchDatamineSource(path, options);
  return { data: JSON.parse(body.toString("utf8")), source };
}
