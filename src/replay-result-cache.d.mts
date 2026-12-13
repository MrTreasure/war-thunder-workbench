export function replayCacheScope(accountId: string): Promise<string>;
export function purgeLegacyReplayParts(scope: string, signal?: AbortSignal): Promise<void>;
export function inspectReplayResultCache(scope: string): Promise<{ count: number; bytes: number } | null>;
export function clearReplayResultCache(scope: string): Promise<void>;
export function readBoundedChunks(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  limit: number,
  signal: AbortSignal,
  errorMessage: string,
): Promise<{ chunks: Uint8Array<ArrayBuffer>[]; total: number }>;
