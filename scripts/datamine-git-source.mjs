import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

export const repository = "gszabi99/War-Thunder-Datamine";
export const parserVersion = "datamine-git-v2";
export function fullSha(value) {
  assert(
    typeof value === "string" && /^[a-f0-9]{40}$/.test(value),
    "Expected full 40-character Git SHA",
  );
  return value;
}
export function cleanEnvironment(env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        !/proxy/i.test(key) &&
        !/^GIT_/i.test(key) &&
        !/^(SSH_ASKPASS|CURL_HOME|XDG_CONFIG_HOME)$/i.test(key),
    ),
  );
}
export function gitEnvironment() {
  // Child-only empty home prevents libcurl from reading the user's .netrc.
  return {
    ...cleanEnvironment(),
    HOME: "/dev/null",
    XDG_CONFIG_HOME: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "/bin/false",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_LFS_SKIP_SMUDGE: "1",
  };
}
export const gitConfig = [
  "-c",
  "http.proxy=",
  "-c",
  "https.proxy=",
  "-c",
  "credential.helper=",
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.attributesFile=/dev/null",
  "-c",
  "http.followRedirects=false",
  "-c",
  "http.extraHeader=",
  "-c",
  "http.cookieFile=",
  "-c",
  "protocol.allow=never",
  "-c",
  "protocol.https.allow=always",
  "-c",
  "maintenance.auto=false",
  "-c",
  "gc.auto=0",
];
export async function execute(
  command,
  args,
  {
    cwd,
    env = cleanEnvironment(),
    input,
    limit = 128 * 1024 * 1024,
    timeout = 120000,
    onCommand,
    forwardStderr = false,
  } = {},
) {
  onCommand?.(command, args);
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const chunks = [];
    let size = 0,
      stderr = "",
      failure;
    const timer = setTimeout(() => {
      failure = new Error(`${command} timed out; no retry`);
      child.kill("SIGTERM");
    }, timeout);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        failure = new Error(`${command} output exceeds limit`);
        child.kill("SIGTERM");
      } else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
      if (forwardStderr) process.stderr.write(chunk);
    });
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") failure = error;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure || code !== 0)
        reject(
          failure ||
            Object.assign(new Error(`${command} exited ${code}: ${stderr}`), { exitCode: code }),
        );
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(input);
  });
}
export async function git(args, options = {}) {
  return execute(
    "git",
    [...gitConfig, ...(options.allowLocal ? ["-c", "protocol.file.allow=always"] : []), ...args],
    { cwd: "/", ...options, env: gitEnvironment() },
  );
}
export async function gitText(args, options) {
  return (await git(args, options)).toString("utf8").trim();
}
export function safeSourcePath(path) {
  assert(
    typeof path === "string" &&
      path.length > 0 &&
      path.length <= 4096 &&
      ![...path].some(
        (character) =>
          character === "\\" || character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) &&
      !path.startsWith("/") &&
      path.split("/").every((part) => part && part !== "." && part !== ".."),
    "Unsafe repository source path",
  );
  return path;
}
/** Reads immutable Git objects, never the mutable checkout. Missing is established by ls-tree. */
export async function readGitSource(input, options) {
  const { path, repositoryPath, commit } =
    typeof input === "string" ? { ...options, path: input } : input;
  fullSha(commit);
  safeSourcePath(path);
  const cwd = repositoryPath;
  await gitText(["cat-file", "-e", `${commit}^{commit}`], { cwd });
  const entry = await git(["ls-tree", "-z", commit, "--", `:(literal)${path}`], { cwd });
  if (!entry.length)
    throw Object.assign(new Error(`Source absent at ${commit}: ${path}`), {
      code: "SOURCE_ABSENT",
    });
  const match = /^(100644|100755) blob ([a-f0-9]{40})\t([^\0]+)\0$/.exec(entry.toString("utf8"));
  assert(match && match[3] === path, "Source is not a regular Git blob");
  const body = await git(["show", `${commit}:${path}`], { cwd });
  const gitBlobSha1 = await gitText(["hash-object", "--stdin"], { cwd, input: body });
  assert.equal(gitBlobSha1, match[2], "Git content/blob ID mismatch");
  return {
    body,
    provenance: {
      repository,
      commit,
      path,
      url: `https://raw.githubusercontent.com/${repository}/${commit}/${path}`,
      checkedAt: new Date().toISOString(),
      bytes: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      gitBlobSha1,
      sourceKind: "datamine-git",
      parserVersion,
      verification: "git-object-blob",
    },
  };
}
/** Compare two immutable pins after the caller has fast-forwarded its local master. */
export async function diffGitSources({ repositoryPath, fromCommit, toCommit }) {
  fullSha(fromCommit);
  fullSha(toCommit);
  const data = await git(
    [
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "--name-status",
      "-z",
      fromCommit,
      toCommit,
      "--",
    ],
    { cwd: repositoryPath },
  );
  const fields = data.toString("utf8").split("\0");
  fields.pop();
  assert(fields.length % 2 === 0, "Invalid Git diff response");
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) {
    assert(/^[ADMT]$/.test(fields[i]), "Unexpected Git change status");
    changes.push({ status: fields[i], path: safeSourcePath(fields[i + 1]) });
  }
  return changes;
}
