export type ReplaySandboxMatch = { session: string; map: string };
export type ReplaySandboxAssets = {
  maps: Record<string, { name: string; mode: string; image: string }>;
  icons: Record<string, string>;
  awardIcons?: unknown;
  decoderSource?: string;
  resolveAwardURL?: (path: string) => string;
};

export function mountReplaySandbox(
  root: Document | ShadowRoot,
  asset: ReplaySandboxAssets,
  matches: ReplaySandboxMatch[],
  options?: { initialSession?: string; basic?: boolean; browserDetails?: boolean; demo?: boolean; recentStatsHref?: (nickname: string) => string; onExit?: () => void },
): () => void;
