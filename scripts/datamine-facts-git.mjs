import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  git,
  gitText,
  fullSha,
  safeSourcePath,
  repository,
  readGitSource,
} from "./datamine-git-source.mjs";

const repositories = new Map();
// Reject partial clones before any object read: a promisor may otherwise fetch missing blobs.
async function completeRepository(repositoryPath) {
  if (!repositoryPath) throw new Error("Provide --repository or WT_DATAMINE_REPOSITORY.");
  const path = resolve(repositoryPath);
  if (!repositories.has(path)) {
    const validation = (async () => {
      const options = { cwd: path };
      assert.equal(
        await gitText(["rev-parse", "--is-shallow-repository"], options),
        "false",
        "Facts require a complete Git repository, not a shallow clone",
      );
      const config = await gitText(["config", "--local", "--null", "--list"], options);
      for (const entry of config.split("\0").filter(Boolean)) {
        const [key, value] = entry.split("\n");
        assert(
          !/^extensions\.partialclone$/i.test(key) &&
            !(/^remote\..+\.promisor$/i.test(key) && !/^(false|no|off|0)$/i.test(value)),
          "Facts require a complete Git repository; partial/promisor clones may fetch objects",
        );
      }
    })();
    repositories.set(path, validation);
    validation.catch(() => repositories.delete(path));
  }
  return repositories.get(path);
}

export async function readFactSource(input) {
  await completeRepository(input.repositoryPath);
  const result = await readGitSource(input);
  return {
    ...result,
    provenance: {
      ...result.provenance,
      parserVersion: input.parserVersion || result.provenance.parserVersion,
    },
  };
}

// Enumerate the exact directory tree at the audit pin; no GitHub contents API index.
export async function listGitDirectory({ repositoryPath, commit, path }) {
  fullSha(commit);
  safeSourcePath(path);
  await completeRepository(repositoryPath);
  const options = { cwd: repositoryPath };
  await gitText(["cat-file", "-e", `${commit}^{commit}`], options);
  const entry = await git(["ls-tree", "-z", commit, "--", `:(literal)${path}`], options);
  if (!entry.length)
    throw Object.assign(new Error(`Source directory absent at ${commit}: ${path}`), {
      code: "SOURCE_ABSENT",
    });
  const tree = /^040000 tree ([a-f0-9]{40})\t([^\0]+)\0$/.exec(entry.toString("utf8"));
  assert(tree && tree[2] === path, "Source is not an exact Git directory tree");
  const listing = await git(["ls-tree", "-z", tree[1]], options);
  const entries = listing
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const match = /^(\d{6}) (blob|tree|commit) ([a-f0-9]{40})\t(.+)$/.exec(line);
      assert(match, "Invalid Git directory entry");
      return {
        mode: match[1],
        type: match[2],
        sha: match[3],
        path: safeSourcePath(`${path}/${match[4]}`),
      };
    });
  return {
    entries,
    provenance: {
      repository,
      commit,
      path,
      url: `https://github.com/${repository}/tree/${commit}/${path}`,
      checkedAt: new Date().toISOString(),
      gitTreeSha1: tree[1],
      verification: "git-object-tree",
      entries: entries.length,
    },
  };
}
