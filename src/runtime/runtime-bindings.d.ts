// Explicit JS interop contracts, independent of template allowJs settings.
// No same-name declaration files are placed beside runtime implementations.

declare module "*replay-sandbox.implementation.mjs" {
  export const mountReplaySandbox: typeof import("../../docs/replay-sandbox-preview/sandbox.mjs").mountReplaySandbox;
}

declare module "*replay-model.implementation.mjs" {
  export const verifyMatches: typeof import("../../docs/replay-sandbox-preview/model.mjs").verifyMatches;
}

declare module "*replay-client.implementation.mjs" {
  export const openBrowserReplay: typeof import("../../docs/replay-sandbox-preview/browser-replay-client.mjs").openBrowserReplay;
}

declare module "*replay-view.implementation.mjs" {
  export const matchOfficialReplay: typeof import("../../docs/replay-sandbox-preview/browser-replay-view.mjs").matchOfficialReplay;
}

declare module "*training-blk.implementation.mjs" {
  export const write: typeof import("../../previews/cas-training/blk.mjs").write;
  export const parse: typeof import("../../previews/cas-training/blk.mjs").parse;
  export const child: typeof import("../../previews/cas-training/blk.mjs").child;
  export const value: typeof import("../../previews/cas-training/blk.mjs").value;
}

declare module "*training-local-core.implementation.mjs" {
  export const createLocalMission: typeof import("../../previews/cas-training/local-core.mjs").createLocalMission;
}

declare module "*app-update-build.implementation.mjs" {
  export const appUpdateBuildPlugin: typeof import("../../scripts/app-update-build.mjs").appUpdateBuildPlugin;
}
