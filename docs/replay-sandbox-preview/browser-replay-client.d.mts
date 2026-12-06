export type BrowserReplayProgress = { phase: 'downloading'; complete: number; count: number } |
  { phase: 'decoding' | 'reviewing' };
export type BrowserReplayPart = { index: number; url: string };
export type BrowserReplayRoster = { slot: number; nickname: string }[];
export type BrowserReplayDecoder = { runtime: string; wasm: string; dictionary: string };

export function openBrowserReplay(config: {
  session: string; parts: BrowserReplayPart[]; scope: string; remember: boolean; decoder: BrowserReplayDecoder;
}, options: {
  signal: AbortSignal;
  createWorker?: () => Worker;
  onProgress?: (progress: BrowserReplayProgress) => void;
  reviewNicknames: (roster: BrowserReplayRoster, signal: AbortSignal) => Promise<number[] | null>;
}): Promise<{ replay: unknown; bytes: number; fromCache: boolean }>;
