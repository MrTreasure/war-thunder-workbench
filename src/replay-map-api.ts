import { verifyMatches } from "../docs/replay-sandbox-preview/model.mjs";
import { openBrowserReplay, type BrowserReplayDecoder, type BrowserReplayPart, type BrowserReplayProgress } from "../docs/replay-sandbox-preview/browser-replay-client.mjs";
import { matchOfficialReplay } from "../docs/replay-sandbox-preview/browser-replay-view.mjs";
import type { ReplaySandboxAssets } from "../docs/replay-sandbox-preview/sandbox.mjs";
import { statsRequest } from "./player-stats-api";
import { productionReplayAssets, productionReplayCatalog } from "./replay-browser-release.mjs";
import { readBoundedChunks, replayCacheScope } from "./replay-result-cache.mjs";

const assetDirectory = "https://render.mrtreasure.cc/war-thunder-trees/assets/";
const hashedAsset = /^(?:\/war-thunder-trees\/assets\/|\.\.\/assets\/)?(replay-[A-Za-z0-9_-]+\.[a-f0-9]{16}\.(?:webp|svg|avif))$/u;
const portableFile = /^\/war-thunder-trees\/assets\/(replay-[A-Za-z0-9_-]+\.[a-f0-9]{16}\.(?:js|wasm|txt|zip|webp|svg|avif))$/u;
const maxEncodedPacket = 16 * 1024 * 1024;
const maxInflatedPacket = 64 * 1024 * 1024;

function replayAssetURL(path: string, base = assetDirectory) {
  const filename = typeof path === "string" && hashedAsset.exec(path)?.[1];
  if (!filename) throw Error("回放地图资源格式无效。");
  return base + filename;
}

function portableReplayURL(path: string) {
  const filename = typeof path === "string" && portableFile.exec(path)?.[1];
  if (!filename) throw Error("回放资源格式无效。");
  return productionReplayAssets + filename;
}

type ReplayMapResponse = {
  schemaVersion: number;
  roomId: string;
  assetRevision: string;
  packet: string;
  assets: ReplaySandboxAssets;
};

function normalizeAwardIcons(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value).flatMap(([key, layers]) => {
    if (!Array.isArray(layers) || layers.length < 2 || layers.length > 5) return [];
    const normalized = layers.map((layer: { src?: unknown; box?: unknown } | null) => {
      if (!layer || typeof layer.src !== "string" || !Array.isArray(layer.box) || layer.box.length !== 4 ||
        !layer.box.every((part) => Number.isFinite(part) && part >= 0 && part <= 100)) return null;
      const filename = hashedAsset.exec(layer.src)?.[1];
      return filename ? { src: `../assets/${filename}`, box: layer.box } : null;
    });
    return normalized.every(Boolean) ? [[key, normalized]] : [];
  }));
}

export function isReplayProfileSnapshot(value: unknown): value is string {
  return typeof value === "string" && /^snap_[A-Za-z0-9_-]{10,60}$/u.test(value);
}

type ReplayBrowserManifest = {
  schemaVersion: number;
  roomId: string;
  sessionIdHex: string;
  selfTeam: number | null;
  selfUid: string | null;
  viewTeam?: number;
  viewUid?: string;
  parts: BrowserReplayPart[];
};

type BrowserReplayCatalog = {
  decoder: BrowserReplayDecoder;
  sourceURL: string;
  icons: ReplaySandboxAssets["icons"];
  awardIcons?: unknown;
};

const browserCatalog = import.meta.env.VITE_WT_REPLAY_BROWSER_CATALOG as string | undefined;

async function waitForMapImage(url: string, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    const abort = () => finish(signal.reason);
    const timer = setTimeout(() => finish(Error("地图底图读取超时。")), 12000);
    function finish(error?: unknown) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      image.onload = image.onerror = null;
      if (error) { image.removeAttribute("src"); reject(error); }
      else resolve();
    }
    signal.addEventListener("abort", abort, { once: true });
    image.onload = () => finish();
    image.onerror = () => finish(Error("地图底图暂时不可用。"));
    image.src = url;
  });
  signal.throwIfAborted();
  return url;
}

async function openOfficialReplayMap(
  roomId: string, accountId: string, snapshot: string | undefined,
  catalogURL: string, production: boolean, signal: AbortSignal, onProgress?: (progress: BrowserReplayProgress) => void,
) {
  const root = `recent-matches/replays/${roomId}/browser-`;
  const search = isReplayProfileSnapshot(snapshot) ? `?snapshot=${encodeURIComponent(snapshot)}` : "";
  const [manifest, { default: catalogue }] = await Promise.all([
    statsRequest<ReplayBrowserManifest>(`${root}manifest${search}`, undefined, signal),
    import(/* @vite-ignore */ catalogURL) as Promise<{ default: BrowserReplayCatalog }>,
  ]);
  const session = BigInt(roomId).toString(16).padStart(16, "0");
  if (manifest?.schemaVersion !== 1 || manifest.roomId !== roomId || manifest.sessionIdHex !== session)
    throw Error("官方录像清单与对局不一致，请重试。");
  const decoder = production ? {
    runtime: portableReplayURL(catalogue.decoder.runtime), wasm: portableReplayURL(catalogue.decoder.wasm),
    dictionary: portableReplayURL(catalogue.decoder.dictionary),
  } : catalogue.decoder;
  const createWorker = location.origin === "https://wt.app.qmuse.pub"
    ? (await import("../docs/replay-sandbox-preview/browser-replay.worker.mjs?worker&inline")).default
    : undefined;
  const scope = await replayCacheScope(accountId);
  const { replay } = await openBrowserReplay({
    session, parts: manifest.parts, decoder, scope, remember: true,
  }, {
    signal, onProgress, createWorker: createWorker ? () => new createWorker() : undefined,
    async reviewNicknames(roster, reviewSignal) {
      const candidates = roster.filter(({ nickname }) => !!nickname);
      if (!candidates.length) return [];
      try {
        const result = await statsRequest<{ version: number; roomId: string; approvedSlots: number[] }>(
          `${root}review${search}`, { version: 1, roster: candidates }, reviewSignal,
        );
        return result?.version === 1 && result.roomId === roomId && Array.isArray(result.approvedSlots) ? result.approvedSlots : null;
      } catch {
        reviewSignal.throwIfAborted();
        return null;
      }
    },
  });
  const viewUid = manifest.viewUid ?? manifest.selfUid;
  const bytes = typeof viewUid === "string" && /^[1-9][0-9]{0,19}$/u.test(viewUid)
    ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`replay-focus-v1:${session}:${viewUid}`))
    : null;
  const focusKey = bytes ? Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("") : undefined;
  const icons = production ? Object.fromEntries(Object.entries(catalogue.icons).map(([key, url]) => [key, portableReplayURL(url)])) : catalogue.icons;
  const { match, maps, fallbackImage } = matchOfficialReplay(replay, { ...manifest, focusKey }, { ...catalogue, icons });
  const assets: ReplaySandboxAssets = { maps, icons,
    awardIcons: normalizeAwardIcons(catalogue.awardIcons), resolveAwardURL: (url) => replayAssetURL(url, production ? productionReplayAssets : assetDirectory),
    decoderSource: /^\/war-thunder-trees\/assets\/replay-decoder-source\.[a-f0-9]{16}\.zip$/u.test(catalogue.sourceURL)
      ? (production ? portableReplayURL(catalogue.sourceURL) : catalogue.sourceURL) : undefined };
  const matches = verifyMatches({ version: 16, matches: [match] }, maps, assets.icons, true, { allowMissingFinal: true });
  const map = maps[match.map];
  map.image = await waitForMapImage(map.image, signal).catch(() => waitForMapImage(fallbackImage, signal));
  async function settle(settlementSignal: AbortSignal) {
    const accepted = await statsRequest<{ version: number; roomId: string; ok: boolean }>(`${root}finish${search}`, {}, settlementSignal);
    if (accepted?.version !== 1 || accepted.roomId !== roomId || accepted.ok !== true)
      throw Error("无法确认本次地图回放，请重试。");
  }
  return { assets, matches, mapName: map.name, browserDetails: true, settle };
}

export async function openReplayMap(roomId: string, options: {
  signal: AbortSignal; accountId: string; snapshot?: string; onProgress?: (progress: BrowserReplayProgress) => void;
}) {
  const { signal, accountId, snapshot, onProgress } = options;
  if (location.origin === "https://wt.app.qmuse.pub" || location.origin === "https://wt.mrtreasure.cc") {
    return openOfficialReplayMap(roomId, accountId, snapshot,
      productionReplayAssets + productionReplayCatalog, true, signal, onProgress);
  }
  if (location.origin === "https://render.mrtreasure.cc" && browserCatalog &&
    /^replay-catalog\.[a-f0-9]{16}\.js$/u.test(browserCatalog)) {
    return openOfficialReplayMap(roomId, accountId, snapshot,
      `/war-thunder-trees/assets/${browserCatalog}`, false, signal, onProgress);
  }
  const data = await statsRequest<ReplayMapResponse>(`recent-matches/replays/${roomId}/open`, {}, signal);
  if (data?.schemaVersion !== 1 || data.roomId !== roomId || !data.assetRevision ||
    typeof data.packet !== "string" || data.packet.length > maxEncodedPacket || !data.assets?.icons ||
    !data.assets.maps || Object.keys(data.assets.maps).length !== 1 || Object.keys(data.assets.icons).length > 256)
    throw Error("回放录像包不完整，请重试。");
  const assets: ReplaySandboxAssets = {
    maps: Object.fromEntries(Object.entries(data.assets.maps).map(([id, map]) =>
      [id, { ...map, image: replayAssetURL(map.image) }])),
    icons: Object.fromEntries(Object.entries(data.assets.icons).map(([id, path]) => [id, replayAssetURL(path)])),
    awardIcons: normalizeAwardIcons(data.assets.awardIcons),
    resolveAwardURL: replayAssetURL,
  };
  const encoded = atob(data.packet);
  const bytes = Uint8Array.from(encoded, (character) => character.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const { chunks } = await readBoundedChunks(stream, maxInflatedPacket, signal, "回放录像包解压超出限制。");
  signal.throwIfAborted();
  const matches = verifyMatches(JSON.parse(await new Blob(chunks).text()), assets.maps, assets.icons, true);
  const match = matches[0];
  if (!match || match.session !== BigInt(roomId).toString(16).padStart(16, "0"))
    throw Error("回放房间与录像不一致，请重新打开。");
  return { assets, matches, mapName: assets.maps[match.map]?.name ?? "地图回放", browserDetails: false, settle: undefined };
}
