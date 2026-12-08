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
  // Already published CSV packages retain the exact source on preview vehicles.
  const versions = (payload.previewVehicles || []).flatMap(({ unit }) => {
    const source = unit.provenance;
    const commit = source?.source.match(
      /^https:\/\/github\.com\/gszabi99\/War-Thunder-Datamine\/blob\/([a-f0-9]{40})\//,
    )?.[1];
    return source && versionPattern.test(source.version) && commit
      ? [{ version: source.version, commit }]
      : [];
  });
  versions.sort((a, b) => {
    const left = a.version.split(".").map(Number),
      right = b.version.split(".").map(Number);
    for (let i = 0; i < 4; i++) if (left[i] !== right[i]) return right[i]! - left[i]!;
    return 0;
  });
  return versions[0] || null;
}
