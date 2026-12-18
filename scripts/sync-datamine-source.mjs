import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, rename, rm, lstat, realpath, readFile, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  repository,
  parserVersion,
  fullSha,
  cleanEnvironment,
  execute,
  git,
  gitText,
  readGitSource,
  diffGitSources,
} from "./datamine-git-source.mjs";
export { repository, cleanEnvironment, readGitSource, diffGitSources };
export const subtrees = ["aces.vromfs.bin_u", "char.vromfs.bin_u", "lang.vromfs.bin_u"];
const api = `https://api.github.com/repos/${repository}/commits/master`;
const exists = async (path) => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
};
export function mirrorRepositoryUrl(value = "https://ghfast.top") {
  const url = new URL(value);
  assert(
    url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash,
    "Invalid HTTPS public mirror",
  );
  const suffix = `/https://github.com/${repository}.git`;
  if (url.pathname === suffix) return url.href;
  assert(url.pathname === "/", "Mirror must be an HTTPS origin or the fixed public repository URL");
  return url.origin + suffix;
}
export function curlArguments(url, proxy) {
  assert.equal(url, api);
  if (proxy) {
    const parsed = new URL(proxy);
    assert(
      ["http:", "https:"].includes(parsed.protocol) &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash,
      "Invalid metadata proxy",
    );
  }
  return [
    "-q",
    "--silent",
    "--show-error",
    "--proto",
    "=https",
    "--connect-timeout",
    "20",
    "--max-time",
    "90",
    "--max-filesize",
    "4000000",
    ...(proxy ? ["--proxy", proxy, "--noproxy", ""] : ["--proxy", "", "--noproxy", "*"]),
    "--header",
    "Accept: application/vnd.github+json",
    "--user-agent",
    parserVersion,
    "--write-out",
    "\n%{http_code}",
    url,
  ];
}
async function officialMaster(proxy) {
  const response = await execute("curl", curlArguments(api, proxy), {
    timeout: 95000,
    limit: 4000100,
  });
  const text = response.toString("utf8"),
    split = text.lastIndexOf("\n");
  const status = Number(text.slice(split + 1));
  if (status !== 200)
    throw Object.assign(new Error(`Official metadata HTTP ${status}; stopped without retries`), {
      status,
    });
  const body = Buffer.from(text.slice(0, split));
  const data = JSON.parse(body);
  fullSha(data.sha);
  fullSha(data.commit?.tree?.sha);
  return {
    commit: data.sha,
    tree: data.commit.tree.sha,
    url: api,
    checkedAt: new Date().toISOString(),
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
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
async function inspectRepository(repositoryPath, commandOptions) {
  const opts = { ...commandOptions, cwd: repositoryPath };
  assert.equal(
    await realpath(repositoryPath),
    repositoryPath,
    "Repository symlinks are not supported",
  );
  assert(
    (await lstat(resolve(repositoryPath, ".git"))).isDirectory(),
    "Expected standalone non-bare Git worktree",
  );
  // Reject local configuration that could redirect requests, send secrets, execute filters/hooks,
  // or make this a partial/sparse/shared worktree. System/global config is never loaded.
  const config = (await git(["config", "--local", "--no-includes", "--list", "-z"], opts)).toString(
    "utf8",
  );
  const allowed =
    /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|protectntfs|protecthfs)|remote\.origin\.(url|fetch)|branch\.master\.(remote|merge))$/;
  for (const item of config.split("\0").filter(Boolean))
    assert(
      allowed.test(item.split("\n")[0]),
      `Unsupported repository config: ${item.split("\n")[0]}`,
    );
  assert.equal(await gitText(["rev-parse", "--is-bare-repository"], opts), "false");
  assert.equal(
    await gitText(["rev-parse", "--is-shallow-repository"], opts),
    "false",
    "Shallow repository refused",
  );
  assert.equal(await gitText(["rev-parse", "--show-object-format"], opts), "sha1");
  for (const path of [
    "objects/info/alternates",
    "objects/info/http-alternates",
    "info/sparse-checkout",
    "shallow",
    "commondir",
    "info/grafts",
  ])
    assert(
      !(await exists(resolve(repositoryPath, ".git", path))),
      `Partial/shared repository refused: ${path}`,
    );
  assert.equal(
    await gitText(["symbolic-ref", "--quiet", "HEAD"], opts),
    "refs/heads/master",
    "Repository must be on master",
  );
  const indexFlags = await gitText(["ls-files", "-v"], opts);
  assert(
    !indexFlags.split("\n").some((line) => /^[a-zS]/.test(line)),
    "Hidden index flags refused",
  );
  assert.equal(
    await gitText(
      ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"],
      opts,
    ),
    "",
    "Dirty repository refused (including untracked/ignored files)",
  );
  return opts;
}
export async function probeMirror(mirror) {
  const remoteUrl = mirrorRepositoryUrl(mirror);
  const output = await gitText(["ls-remote", "--exit-code", remoteUrl, "refs/heads/master"], {
    timeout: 90000,
  });
  assert(
    /^[a-f0-9]{40}\s+refs\/heads\/master$/.test(output),
    "Invalid remote master advertisement",
  );
  return { remoteUrl, commit: fullSha(output.split(/\s/)[0]) };
}
/** Second argument is a dependency seam for offline fixtures; CLI cannot override official metadata/repo. */
export async function sync(options, dependencies = {}) {
  const commit = fullSha(options.commit);
  const rootInput = resolve(
    options.root || process.env.WT_DATAMINE_ROOT || "artifacts/private-datamine-source",
  );
  await mkdir(rootInput, { recursive: true });
  const root = await realpath(rootInput);
  const repositoryInput = resolve(options.repository || resolve(root, "repository"));
  await mkdir(dirname(repositoryInput), { recursive: true });
  const repositoryPath = resolve(
    await realpath(dirname(repositoryInput)),
    repositoryInput.split("/").at(-1),
  );
  assert(
    repositoryPath !== root && !root.startsWith(repositoryPath + "/"),
    "Repository cannot contain source root",
  );
  const remoteUrl = dependencies.remoteUrl || mirrorRepositoryUrl(options.mirror);
  const commandOptions = {
    allowLocal: dependencies.allowLocal === true,
    onCommand: dependencies.onCommand,
  };
  const locks = [];
  let created = false,
    verifiedClone = false;
  try {
    for (const lock of [resolve(root, ".sync.lock"), `${repositoryPath}.sync.lock`]) {
      await mkdir(lock, { mode: 0o700 });
      locks.push(lock);
      await writeFile(
        resolve(lock, "owner.json"),
        JSON.stringify({ pid: process.pid, commit, startedAt: new Date().toISOString() }),
      );
    }
    const existing = await exists(repositoryPath);
    let opts;
    if (existing) opts = await inspectRepository(repositoryPath, commandOptions);
    const official = await (dependencies.readOfficial || officialMaster)(options["metadata-proxy"]);
    assert.equal(fullSha(official.commit), commit, "Requested commit differs from official master");
    fullSha(official.tree);
    const remoteMaster = async () => {
      const result = await gitText(["ls-remote", "--exit-code", remoteUrl, "refs/heads/master"], {
        ...commandOptions,
        timeout: 90000,
      });
      assert(
        /^[a-f0-9]{40}\s+refs\/heads\/master$/.test(result),
        "Invalid remote master advertisement",
      );
      assert.equal(
        result.split(/\s/)[0],
        commit,
        "Mirror master mismatch (lagging or changed); current preserved",
      );
    };
    await remoteMaster(); // No object transfer before official/mirror agreement.
    let transferred = false;
    const previousHead = existing ? await gitText(["rev-parse", "HEAD"], opts) : null;
    if (!existing) {
      created = true;
      await git(
        [
          "clone",
          "--progress",
          "--template=",
          "--no-local",
          "--branch",
          "master",
          "--",
          remoteUrl,
          repositoryPath,
        ],
        { ...commandOptions, timeout: 7200000, forwardStderr: true },
      );
      opts = await inspectRepository(repositoryPath, commandOptions);
      transferred = true;
    } else {
      const head = await gitText(["rev-parse", "HEAD"], opts);
      const tracking = await gitText(["rev-parse", "refs/remotes/origin/master"], opts);
      try {
        await git(["merge-base", "--is-ancestor", head, tracking], opts);
      } catch {
        throw new Error("Local commits/divergence from last remote master refused");
      }
      if (head !== commit) {
        await git(
          [
            "fetch",
            "--progress",
            "--no-recurse-submodules",
            "--",
            remoteUrl,
            "refs/heads/*:refs/remotes/origin/*",
          ],
          { ...opts, timeout: 7200000, forwardStderr: true },
        );
        transferred = true;
      }
    }
    assert.equal(
      await gitText(["rev-parse", "--is-shallow-repository"], opts),
      "false",
      "Shallow fetch refused",
    );
    assert.equal(
      await gitText(["rev-parse", "refs/remotes/origin/master"], opts),
      commit,
      "Fetched master commit mismatch",
    );
    assert.equal(
      await gitText(["rev-parse", `${commit}^{tree}`], opts),
      official.tree,
      "Official commit tree mismatch",
    );
    await git(["merge-base", "--is-ancestor", "HEAD", commit], opts); // Reject non-FF before checkout mutation.
    // Only extend a verified fast-forward chain. A missing/stale receipt, or a
    // checkout advanced by an interrupted sync, requires full connectivity.
    const receipt = resolve(root, "current.json");
    const prior =
      existing && (await exists(receipt)) ? JSON.parse(await readFile(receipt, "utf8")) : null;
    const continuous =
      prior?.schemaVersion === 2 &&
      prior.mode === "git" &&
      prior?.repository === repository &&
      prior.commit === previousHead &&
      prior.git?.head === previousHead &&
      prior.git.fullHistory === true &&
      prior.repositoryPath === relative(root, repositoryPath);
    // Pre-upgrade sync ran fsck on every transfer, not on unchanged HEAD.
    let fullCheckAt =
      continuous &&
      (prior.git.fullCheckAt ??
        (prior.comparison?.commit === previousHead && prior.comparison.baseCommit !== previousHead
          ? prior.checkedAt
          : null));
    const day = 86400000;
    const age = Date.now() - Date.parse(fullCheckAt);
    // Prefer the existing 04:00 Shanghai check; never defer past seven days.
    const quietWindow = (new Date().getUTCHours() + 8) % 24 === 4;
    let verification = "unchanged";
    if (!(age >= 0 && age < 7 * day) || (age >= 6 * day && quietWindow)) {
      await git(["fsck", "--connectivity-only", "--no-dangling"], { ...opts, timeout: 7200000 });
      fullCheckAt = new Date().toISOString();
      verification = "full";
    } else if (transferred) {
      await git(
        [
          "rev-list",
          "--objects",
          "--verify-objects",
          "--no-object-names",
          previousHead + ".." + commit,
        ],
        { ...opts, timeout: 7200000 },
      );
      verification = "incremental";
    }
    await remoteMaster(); // Reject mirror movement during clone/fetch, without retry.
    await git(["merge", "--ff-only", "--no-edit", "refs/remotes/origin/master"], opts);
    const comparison = previousHead
      ? await diffGitSources({ repositoryPath, fromCommit: previousHead, toCommit: commit })
      : null;
    const version = await readGitSource("version", { repositoryPath, commit });
    const gameVersion = version.body.toString("utf8").trim();
    assert(/^\d+(?:\.\d+){2,4}$/.test(gameVersion), "Invalid game version");
    await inspectRepository(repositoryPath, commandOptions);
    assert.equal(await gitText(["rev-parse", "HEAD"], opts), commit);
    verifiedClone = true;
    const current = {
      schemaVersion: 2,
      mode: "git",
      repository,
      sourceKind: "datamine-git",
      commit,
      version: gameVersion,
      gameVersion,
      checkedAt: new Date().toISOString(),
      repositoryPath: relative(root, repositoryPath),
      git: {
        branch: "master",
        remoteUrl,
        head: commit,
        fullHistory: true,
        fullCheckAt,
        verification,
      },
      comparison: comparison
        ? { baseCommit: previousHead, commit, changedFiles: comparison.length }
        : null,
      official,
      versionSource: version.provenance,
    };
    await atomicJson(resolve(root, "current.json"), current);
    console.log(JSON.stringify({ phase: "ready", transferred, ...current }));
    return current;
  } catch (error) {
    error.pointerChanged = false;
    if (created && !verifiedClone) await rm(repositoryPath, { recursive: true, force: true });
    throw error;
  } finally {
    for (const lock of locks.reverse()) await rm(lock, { recursive: true });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2),
      options = {};
    const allowed = ["commit", "root", "mirror", "metadata-proxy", "repository"];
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
    await sync(options);
  } catch (error) {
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
  }
}
