export const productionReplayAssets = "https://assets.mrtreasure.cc/war-thunder/replay/v1/";
export const productionReplayCatalog = "replay-catalog.8886421941b04e2b.js";
export const previewReplayCatalog = "replay-catalog.8886421941b04e2b.js";

export function replayBrowserSource(origin, previewCatalog) {
  if (origin === "https://render.mrtreasure.cc") {
    const catalog =
      typeof previewCatalog === "string" &&
      /^replay-catalog\.[a-f0-9]{16}\.js$/u.test(previewCatalog)
        ? previewCatalog
        : previewReplayCatalog;
    return { catalogURL: `/war-thunder-trees/assets/${catalog}`, productionAssets: false };
  }
  if (["https://wt.app.qmuse.pub", "https://wt.mrtreasure.cc"].includes(origin)) {
    return { catalogURL: productionReplayAssets + productionReplayCatalog, productionAssets: true };
  }
  return null;
}
