import type { WorkspaceDocument } from "./workspace-context";

/** Server snapshots include revisioned tombstones. Never regress a completed save. */
export function refreshWorkspaceDocuments(
  incoming: WorkspaceDocument[],
  current: WorkspaceDocument[],
): WorkspaceDocument[] {
  const merged = new Map(current.map((document) => [document.key, document]));
  for (const document of incoming) {
    const previous = merged.get(document.key);
    if (!previous || document.revision >= previous.revision) merged.set(document.key, document);
  }
  return [...merged.values()];
}
