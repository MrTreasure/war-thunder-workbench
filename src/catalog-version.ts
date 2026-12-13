import type { CountryPayload } from "./models";

export type DatamineVersion = { version: string; commit: string };
const versionPattern = /^\d+\.\d+\.\d+\.\d+$/;
const commitPattern = /^[a-f0-9]{40}$/;

/** Read the loaded snapshot, so cached data never inherits another release's label. */
export function catalogVersion(payload: CountryPayload | null): DatamineVersion | null {
  if (!payload) return null;
  const declared = payload.datamine;
  if (declared && versionPattern.test(declared.version) && commitPattern.test(declared.commit))
    return declared;
  return null;
}
