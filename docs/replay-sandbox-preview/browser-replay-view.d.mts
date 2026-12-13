import type { BrowserReplayPart } from './browser-replay-client.mjs';
import type { ReplaySandboxAssets, ReplaySandboxMatch } from './sandbox.mjs';

export function matchOfficialReplay(replay: unknown, manifest: {
  sessionIdHex: string; parts: BrowserReplayPart[]; selfTeam: number | null; viewTeam?: number; focusKey?: string;
}, catalogue: unknown): {
  match: ReplaySandboxMatch; maps: ReplaySandboxAssets['maps']; fallbackImage: string;
};
