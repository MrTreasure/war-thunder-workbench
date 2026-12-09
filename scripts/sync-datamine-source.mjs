import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repository = "gszabi99/War-Thunder-Datamine";
export const subtrees = ["aces.vromfs.bin_u", "char.vromfs.bin_u", "lang.vromfs.bin_u"];
const helper = fileURLToPath(new URL("./datamine-safe-extract.py", import.meta.url));
const api = `https://api.github.com/repos/${repository}/git/trees/`;
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const checksum = (body) => createHash("sha256").update(body).digest("hex");
const exists = async (path) => {
  try {
    await stat(path);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
};
export function cleanEnvironment(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/(^|_)proxy$/i.test(key)));
}
export function curlArguments(url, output, proxy) {
  if (!url.startsWith(api)) proxy = undefined; // Metadata proxy can never reach mirror requests.
  return [
    "-q",
    "--silent",
    "--show-error",
    "--location",
    "--max-redirs",
    "3",
    "--proto",
    "=https",
    "--proto-redir",
    "=https",
    "--connect-timeout",
    "20",
    "--max-time",
    url.startsWith(api) ? "180" : "7200",
    "--max-filesize",
    url.startsWith(api) ? "40000000" : "8589934592",
    ...(proxy ? ["--proxy", proxy, "--noproxy", ""] : ["--proxy", "", "--noproxy", "*"]),
    "--output",
    output,
    "--write-out",
    "%{http_code}",
    url,
  ];
}
async function run(command, args, { capture = false } = {}) {
  return await new Promise((done, reject) => {
    const child = spawn(command, args, {
      env: cleanEnvironment(),
      stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
    });
    let stdout = "",
      stderr = "";
    if (capture) {
      child.stdout.on("data", (b) => {
        stdout += b;
        if (stdout.length > 1e6) child.kill();
      });
      child.stderr.on("data", (b) => {
        stderr += b;
        if (stderr.length > 1e6) child.kill();
      });
    }
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? done(stdout)
        : reject(new Error(`${command} exited ${code}: ${stderr.slice(-2000)}`)),
    );
  });
}
async function fetchTo(url, target, proxy) {
  await mkdir(dirname(target), { recursive: true, mode: 0o755 });
  const temp = `${target}.${randomUUID()}.part`;
  try {
    const status = Number(
      (await run("curl", curlArguments(url, temp, proxy), { capture: true })).trim(),
    );
    if (status !== 200) {
      const error = new Error(`HTTP ${status} ${url}; stopped without retries`);
      error.status = status;
      throw error;
    }
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}
async function digestFile(path) {
  let bytes = 0;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  return { bytes, sha256: hash.digest("hex") };
}
async function atomicJson(path, value) {
  const temp = `${path}.${randomUUID()}.next`;
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o644, flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
function proxyUrl(value) {
  if (!value) return undefined;
  const u = new URL(value);
  assert(
    ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash,
    "Invalid metadata proxy",
  );
  return u.href;
}
export async function sync(options) {
  assert(/^[a-f0-9]{40}$/.test(options.commit || ""), "--commit requires a full 40-character SHA");
  const commit = options.commit;
  const root = resolve(
    options.root || process.env.WT_DATAMINE_ROOT || "artifacts/private-datamine-source",
  );
  const mirror = new URL(options.mirror || "https://gh-proxy.com");
  assert(
    mirror.protocol === "https:" &&
      !mirror.username &&
      !mirror.password &&
      !mirror.search &&
      !mirror.hash,
    "Invalid HTTPS mirror",
  );
  const mirrorUrl = `${mirror.href.replace(/\/$/, "")}/https://github.com/${repository}/archive/${commit}.tar.gz`;
  const metadataProxy = proxyUrl(options["metadata-proxy"]);
  await mkdir(resolve(root, "snapshots"), { recursive: true, mode: 0o755 });
  const lock = resolve(root, ".sync.lock");
  await mkdir(lock, { mode: 0o700 }); // Fail closed on concurrent sync; never delete another lock.
  let stage,
    ownedArchive,
    pointerChanged = false;
  const snapshot = resolve(root, "snapshots", commit);
  try {
    await writeFile(
      resolve(lock, "owner.json"),
      JSON.stringify({ pid: process.pid, commit, startedAt: new Date().toISOString() }),
    );
    if (await exists(snapshot)) {
      console.log(JSON.stringify({ phase: "verify-ready", snapshot }));
      if (await exists(resolve(root, "current.json"))) {
        const previous = await json(resolve(root, "current.json"));
        if (previous.commit === commit) {
          const body = await readFile(resolve(snapshot, "manifest.json"));
          assert.equal(body.length, previous.manifest.bytes, "Ready manifest byte mismatch");
          assert.equal(checksum(body), previous.manifest.sha256, "Ready manifest SHA-256 mismatch");
        }
      }
      await run("python3", [helper, "--commit", commit, "--verify", snapshot]);
    } else {
      const trees = resolve(options["tree-dir"] || resolve(root, "trees", commit));
      const ensure = async (name, url) => {
        const path = resolve(trees, `${name}.json`);
        if (!(await exists(path))) {
          assert(!options["tree-dir"], `Missing provided offline tree: ${name}`);
          await fetchTo(url, path, metadataProxy);
        }
        const data = await json(path);
        assert(
          data.truncated === false && Array.isArray(data.tree),
          `Missing/truncated tree ${name}`,
        );
        return data;
      };
      const rootTree = await ensure("root", api + commit);
      assert.equal(rootTree.sha, commit, "Official root metadata commit mismatch");
      for (const name of subtrees) {
        const node = rootTree.tree.find((e) => e.path === name && e.type === "tree");
        assert(node, `Missing subtree ${name}`);
        await ensure(name, api + node.sha + "?recursive=1");
      }
      const archive = resolve(options.archive || resolve(root, "archives", `${commit}.tar.gz`));
      if (!options.archive) ownedArchive = archive;
      if (options.archive)
        assert(await exists(archive), "--archive does not exist; refusing download");
      else if (!(await exists(archive))) await fetchTo(mirrorUrl, archive); // Mirror always uses clean env + --noproxy '*'.
      console.log(JSON.stringify({ phase: "hash-archive", archive }));
      const archiveProof = {
        ...(await digestFile(archive)),
        mode: options.archive ? "provided-local" : "mirror-cache",
        mirrorUrl,
      };
      stage = resolve(root, "snapshots", `.staging-${commit}-${randomUUID()}`);
      await mkdir(stage, { mode: 0o755 });
      const proof = resolve(stage, "archive-proof.json");
      await writeFile(proof, JSON.stringify(archiveProof), { mode: 0o644 });
      await run("python3", [
        helper,
        "--commit",
        commit,
        "--archive",
        archive,
        "--tree-dir",
        trees,
        "--stage",
        stage,
        "--archive-proof",
        proof,
      ]);
      await rm(proof);
      await rename(stage, snapshot);
      stage = undefined;
    }
    const manifestBody = await readFile(resolve(snapshot, "manifest.json"));
    const manifest = JSON.parse(manifestBody);
    const current = {
      schemaVersion: 1,
      repository,
      commit,
      gameVersion: manifest.gameVersion,
      checkedAt: new Date().toISOString(),
      snapshotPath: `snapshots/${commit}`,
      manifest: {
        path: `snapshots/${commit}/manifest.json`,
        bytes: manifestBody.length,
        sha256: checksum(manifestBody),
      },
    };
    await atomicJson(resolve(root, "current.json"), current);
    pointerChanged = true;
    if (ownedArchive) await rm(ownedArchive); // Keep only the immutable archive proof after successful publication.
    console.log(JSON.stringify({ phase: "ready", root, snapshot, ...current }));
    return current;
  } catch (error) {
    error.pointerChanged = pointerChanged;
    throw error;
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true });
    await rm(lock, { recursive: true });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    options = {};
  const allowed = ["commit", "root", "archive", "tree-dir", "mirror", "metadata-proxy"];
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, "");
    assert(
      args[i].startsWith("--") &&
        allowed.includes(name) &&
        args[i + 1] &&
        !args[i + 1].startsWith("--"),
      `Unknown/missing argument ${args[i]}`,
    );
    assert(!Object.hasOwn(options, name), `Duplicate option ${name}`);
    options[name] = args[i + 1];
  }
  await sync(options).catch((error) => {
    console.error(
      JSON.stringify({
        state: "failed",
        error: error.message,
        httpStatus: error.status ?? null,
        classification:
          error.status === 404
            ? "source-http-404"
            : error.status
              ? "http-failure"
              : "local-or-validation-failure",
        pointerChanged: error.pointerChanged ?? false,
      }),
    );
    process.exitCode = 1;
  });
}
