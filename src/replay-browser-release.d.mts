export const productionReplayAssets: string;
export const productionReplayCatalog: string;
export function replayBrowserSource(
  origin: string,
  previewCatalog?: string,
): { catalogURL: string; productionAssets: boolean } | null;
