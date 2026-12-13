import { readFactSource } from "./datamine-facts-git.mjs";
export { listGitDirectory } from "./datamine-facts-git.mjs";

export const datamineRepository = "gszabi99/War-Thunder-Datamine";

export function validateDatamineCommit(commit) {
  if (typeof commit !== "string" || !/^[a-f0-9]{40}$/u.test(commit))
    throw new Error("Provide an explicit full Datamine commit SHA.");
  return commit;
}

// Only immutable local Git objects are sources. No checkout, HTTP or raw cache fallback.
export async function readDatamineSource(path, options = {}) {
  const repositoryPath = options.repositoryPath || process.env.WT_DATAMINE_REPOSITORY;
  if (!repositoryPath) throw new Error("Provide --repository or WT_DATAMINE_REPOSITORY.");
  const { body, provenance } = await readFactSource({
    repositoryPath,
    commit: validateDatamineCommit(options.commit),
    path,
    parserVersion: options.parserVersion,
  });
  return {
    body,
    source: {
      ...provenance,
      parserVersion: options.parserVersion || provenance.parserVersion,
      readAt: provenance.checkedAt,
    },
  };
}
