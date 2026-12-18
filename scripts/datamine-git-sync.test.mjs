import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { sync, mirrorRepositoryUrl, curlArguments } from "./sync-datamine-source.mjs";
import {
  gitText,
  git,
  readGitSource,
  diffGitSources,
  gitEnvironment,
} from "./datamine-git-source.mjs";

async function fixture(t) {
  const dir = await mkdtemp(resolve(tmpdir(), "datamine-git-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const origin = resolve(dir, "origin"),
    root = resolve(dir, "source");
  await mkdir(origin);
  const g = (args) => gitText(args, { cwd: origin, allowLocal: true });
  await g(["init", "-b", "master"]);
  const commit = async (version) => {
    await writeFile(resolve(origin, "version"), version + "\n");
    await g(["add", "."]);
    await g([
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-m",
      version,
    ]);
    return g(["rev-parse", "HEAD"]);
  };
  const first = await commit("1.0.0.0");
  const second = await commit("1.0.0.1");
  let officialCommit = second;
  let officialTree = await g(["rev-parse", `${second}^{tree}`]);
  const commands = [];
  const dependencies = {
    allowLocal: true,
    remoteUrl: origin,
    readOfficial: async () => ({
      commit: officialCommit,
      tree: officialTree,
      url: "fixture://official",
      checkedAt: new Date().toISOString(),
    }),
    onCommand: (command, args) => commands.push([command, ...args]),
  };
  const run = (commit = officialCommit) => sync({ root, commit }, dependencies);
  const official = async (sha) => {
    officialCommit = sha;
    officialTree = await g(["rev-parse", `${sha}^{tree}`]);
  };
  return {
    dir,
    root,
    origin,
    g,
    commit,
    first,
    second,
    run,
    official,
    dependencies,
    commands,
    repo: resolve(root, "repository"),
    pointer: () => readFile(resolve(root, "current.json"), "utf8"),
  };
}

test("full history clone, FF update, pinned read and diff, no duplicate transfer", async (t) => {
  const f = await fixture(t);
  const current = await f.run();
  assert.equal(current.schemaVersion, 2);
  assert.equal(current.mode, "git");
  assert.equal(current.repositoryPath, "repository");
  assert.equal(current.version, current.gameVersion);
  assert.equal(current.git.fullHistory, true);
  assert.equal(current.git.verification, "clone");
  assert(!f.commands.some((args) => args.includes("fsck")));
  const local = (args) => gitText(args, { cwd: f.repo });
  assert.equal(await local(["rev-list", "--count", "master"]), "2");
  assert.equal(await local(["rev-parse", "--is-shallow-repository"]), "false");
  assert.equal(await local(["rev-parse", f.first]), f.first);
  f.commands.length = 0;
  await f.run();
  assert(!f.commands.some((args) => args.includes("fetch") || args.includes("clone")));
  const third = await f.commit("1.0.0.2");
  await f.official(third);
  const next = await f.run();
  assert.equal(next.git.verification, "incremental");
  assert(!Object.hasOwn(next.git, "fullCheckAt"));
  assert(!f.commands.some((args) => args.includes("fsck")));
  assert(
    f.commands.some(
      (args) => args.includes("--verify-objects") && args.includes(f.second + ".." + third),
    ),
  );
  assert.equal(await local(["rev-parse", "HEAD"]), third);
  assert.equal(await local(["rev-list", "--count", "master"]), "3");
  assert.equal(next.comparison.baseCommit, f.second);
  assert.deepEqual(
    await diffGitSources({ repositoryPath: f.repo, fromCommit: f.second, toCommit: third }),
    [{ status: "M", path: "version" }],
  );
  const old = await readGitSource({ path: "version", repositoryPath: f.repo, commit: f.first });
  assert.equal(old.body.toString(), "1.0.0.0\n");
  assert.equal(old.provenance.bytes, 8);
  assert.equal(old.provenance.gitBlobSha1, await f.g(["rev-parse", `${f.first}:version`]));
  assert.equal(old.provenance.sha256.length, 64);
});

test("old receipts never trigger history scans; inconsistent baselines stop locally", async (t) => {
  const f = await fixture(t);
  const pin = await f.run();
  pin.git.fullCheckAt = new Date(0).toISOString();
  await writeFile(resolve(f.root, "current.json"), JSON.stringify(pin));
  f.commands.length = 0;
  assert.equal((await f.run()).git.verification, "unchanged");
  pin.commit = f.first;
  await writeFile(resolve(f.root, "current.json"), JSON.stringify(pin));
  await assert.rejects(f.run(), /baseline mismatch/);
  assert(!f.commands.some((args) => args.includes("fsck") || args.includes("rev-list")));
});

test("dirty, local commits and divergence refused; pointer preserved", async (t) => {
  const f = await fixture(t);
  await f.run();
  const before = await f.pointer();
  await writeFile(resolve(f.repo, "untracked"), "dirty");
  await assert.rejects(f.run(), /Dirty/);
  await rm(resolve(f.repo, "untracked"));
  await writeFile(resolve(f.repo, "version"), "dirty");
  await assert.rejects(f.run(), /Dirty/);
  await git(["add", "."], { cwd: f.repo });
  await git(
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-m",
      "local",
    ],
    { cwd: f.repo },
  );
  await assert.rejects(f.run(), /divergence/);
  const third = await f.commit("1.0.0.2");
  await f.official(third);
  await assert.rejects(f.run(), /divergence/);
  assert.equal(await f.pointer(), before);
});

test("mirror lag, requested pin mismatch, official tree mismatch and rewritten remote refused", async (t) => {
  const f = await fixture(t);
  await f.run();
  const before = await f.pointer();
  await assert.rejects(f.run(f.first), /official master/);
  const third = await f.commit("1.0.0.2");
  await f.official(third);
  await f.g(["reset", "--hard", f.second]);
  await assert.rejects(f.run(), /Mirror master mismatch/);
  assert.equal(await f.pointer(), before);
  await f.g(["reset", "--hard", third]);
  f.dependencies.readOfficial = async () => ({ commit: third, tree: "0".repeat(40) });
  await assert.rejects(f.run(third), /tree mismatch/);
  assert.equal(await f.pointer(), before);
  // A fetched candidate must be reusable after validation failure (local master stayed behind).
  await f.official(third);
  f.dependencies.readOfficial = async () => ({
    commit: third,
    tree: await f.g(["rev-parse", `${third}^{tree}`]),
  });
  await f.run(third);
  await f.g(["reset", "--hard", f.first]);
  await f.official(f.first);
  f.dependencies.readOfficial = async () => ({
    commit: f.first,
    tree: await f.g(["rev-parse", `${f.first}^{tree}`]),
  });
  const ready = await f.pointer();
  await assert.rejects(f.run(), /non-fast-forward|exited 1/);
  assert.equal(await f.pointer(), ready);
});

test("source missing differs from unsafe, directory, symlink or missing commit", async (t) => {
  const f = await fixture(t);
  await mkdir(resolve(f.origin, "folder"));
  await writeFile(resolve(f.origin, "folder", "x"), "x");
  await symlink("version", resolve(f.origin, "link"));
  const commit = await f.commit("1.0.0.2");
  await f.official(commit);
  await f.run();
  const opts = { repositoryPath: f.repo, commit };
  await assert.rejects(readGitSource("absent", opts), { code: "SOURCE_ABSENT" });
  for (const path of ["../version", "/version", "x\\y", "folder/../version", "folder//x", "a\n"])
    await assert.rejects(readGitSource(path, opts), /Unsafe/);
  for (const path of ["folder", "link"])
    await assert.rejects(readGitSource(path, opts), /regular Git blob/);
  await assert.rejects(
    readGitSource("absent", { ...opts, commit: "0".repeat(40) }),
    (error) => error.code !== "SOURCE_ABSENT",
  );
});

test("locks, shallow repo and dangerous local config rejected", async (t) => {
  const f = await fixture(t);
  await f.run();
  const before = await f.pointer();
  await mkdir(resolve(f.root, ".sync.lock"));
  await assert.rejects(f.run(), /EEXIST/);
  await rm(resolve(f.root, ".sync.lock"), { recursive: true });
  await writeFile(resolve(f.repo, ".git", "shallow"), f.second + "\n");
  await assert.rejects(f.run(), /Shallow/);
  await rm(resolve(f.repo, ".git", "shallow"));
  await git(
    ["config", "--local", "url.https://example.invalid/.insteadOf", "https://github.com/"],
    { cwd: f.repo },
  );
  await assert.rejects(f.run(), /Unsupported repository config/);
  assert.equal(await f.pointer(), before);
});

test("public transport is fixed HTTPS and proxy/config/credentials environment isolated", () => {
  for (const value of [
    "http://ghfast.top",
    "https://u:p@ghfast.top",
    "https://ghfast.top/other.git",
    "https://ghfast.top/?x=1",
  ])
    assert.throws(() => mirrorRepositoryUrl(value));
  assert.equal(
    mirrorRepositoryUrl(),
    "https://ghfast.top/https://github.com/gszabi99/War-Thunder-Datamine.git",
  );
  const saved = { ...process.env };
  try {
    Object.assign(process.env, {
      HTTPS_PROXY: "bad",
      all_proxy: "bad",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "url.bad.insteadOf",
      GIT_CONFIG_VALUE_0: "https://",
      GIT_ASKPASS: "bad",
    });
    const env = gitEnvironment();
    assert(!Object.keys(env).some((key) => /proxy/i.test(key)));
    assert.equal(env.GIT_CONFIG_GLOBAL, "/dev/null");
    assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
    assert.equal(env.GIT_TERMINAL_PROMPT, "0");
    assert.equal(env.GIT_CONFIG_COUNT, undefined);
    assert.equal(env.GIT_ASKPASS, "/bin/false");
  } finally {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, saved);
  }
  const args = curlArguments(
    "https://api.github.com/repos/gszabi99/War-Thunder-Datamine/commits/master",
    "http://127.0.0.1:1234",
  );
  assert(args.includes("http://127.0.0.1:1234"));
  assert(!args.includes("--location"));
});
