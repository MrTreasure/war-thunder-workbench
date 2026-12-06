import type { ReplaySandboxAssets, ReplaySandboxMatch } from "./sandbox.mjs";

export function verifyMatches(
  data: unknown,
  maps: ReplaySandboxAssets["maps"],
  icons: ReplaySandboxAssets["icons"],
  local?: boolean,
  options?: { allowMissingFinal?: boolean },
): ReplaySandboxMatch[];
