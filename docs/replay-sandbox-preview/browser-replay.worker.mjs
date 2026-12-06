import { purgeLegacyReplayParts, readReplayResultCache, replayPartManifest, saveReplayResultCache } from '../../src/replay-result-cache.mjs';
import { cachedReplayNicknameBatch, completeCachedReplayNicknameReview, completeReplayNicknameReview, decodeOriginalReplay, loadOfficialReplay, loadOriginalReplay, officialReplayManifest, readBoundedBytes, replayNicknameBatch } from './browser-parser.mjs';
import { productionReplayAssets } from '../../src/replay-browser-release.mjs';

function localAsset(value, kind, extension) {
  if (typeof value !== 'string' || !value) throw Error('未配置本机复盘解析器。');
  const url = new URL(value, location.protocol === 'blob:' ? location.origin : location.href);
  const prefix = new URL(productionReplayAssets);
  const local = url.origin === location.origin && /^(https?:)$/u.test(url.protocol);
  const shared = url.origin === prefix.origin && url.pathname.startsWith(prefix.pathname) &&
    new RegExp(`^replay-${kind}\\.[a-f0-9]{16}\\.${extension}$`, 'u').test(url.pathname.slice(prefix.pathname.length)) &&
    !url.search && !url.hash;
  if ((!local && !shared) || url.username || url.password) throw Error('复盘解析器资源地址无效。');
  return url;
}

async function bytesFor(value, limit, signal) {
  const response = await fetch(value, { signal, credentials: 'omit', redirect: 'error' });
  if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > limit) {
    void response.body?.cancel().catch(() => {});
    throw Error('复盘解析器资源不可用。');
  }
  const bytes = await readBoundedBytes(response.body, limit, signal, '复盘解析器资源大小不符合要求。');
  if (!bytes.byteLength) throw Error('复盘解析器资源大小不符合要求。');
  return bytes;
}

async function loadGoDecoder(config, signal) {
  const assets = config.decoder ?? config.assets;
  const runtime = localAsset(assets?.runtime, 'runtime', 'js');
  const wasm = localAsset(assets?.wasm, 'decoder', 'wasm');
  const dictionaryUrl = localAsset(assets?.dictionary, 'dictionary', 'txt');
  let module, dictionary;
  try {
    [, module, dictionary] = await Promise.all([
      import(runtime.href),
      bytesFor(wasm, 8 * 1024 * 1024, signal).then(WebAssembly.compile),
      bytesFor(dictionaryUrl, 2 * 1024 * 1024, signal),
    ]);
  } catch {
    signal.throwIfAborted();
    throw Error('复盘解析器资源不可用。');
  }
  return ({ session, parts }) => decodeOriginalReplay({ session, parts, module, dictionary });
}

export async function prepareBrowserReplay(config, { reviewNicknames, signal, onProgress = () => {}, loadDecoder = loadGoDecoder }) {
  const { session, hashes, parts, scope, remember } = config;
  const official = parts !== undefined;
  const revision = typeof config.decoder?.wasm === 'string' && /replay-decoder\.([a-f0-9]{16})\.wasm$/u.exec(config.decoder.wasm)?.[1];
  const manifest = official ? { ...officialReplayManifest(session, parts), ...(revision ? { revision } : {}) } : replayPartManifest(session, hashes);
  await purgeLegacyReplayParts(scope, signal).catch(() => {});
  signal.throwIfAborted();
  const hit = remember === true ? await readReplayResultCache(scope, manifest, signal) : null;
  if (hit) {
    const roster = cachedReplayNicknameBatch(hit);
    if (!roster.length) {
      signal.throwIfAborted();
      return { replay: hit, bytes: 0, fromCache: true };
    }
    const approved = await reviewNicknames(roster, signal);
    signal.throwIfAborted();
    const replay = completeCachedReplayNicknameReview(hit, roster, approved === null ? [] : approved);
    if (approved !== null && approved.length < roster.length) await saveReplayResultCache(scope, manifest, replay, { signal, replace: true });
    return { replay, bytes: 0, fromCache: true };
  }

  const decode = await loadDecoder(config, signal);
  const originals = await (official ? loadOfficialReplay : loadOriginalReplay)({ ...manifest, parts, signal, onProgress: (progress) => {
    onProgress({ phase: 'downloading', ...progress });
  } });
  let parsed;
  try {
    signal.throwIfAborted();
    onProgress({ phase: 'decoding' });
    parsed = await decode({ session, parts: originals.parts });
  } finally {
    originals.parts.length = 0;
  }
  signal.throwIfAborted();
  const roster = replayNicknameBatch(parsed);
  const approved = await reviewNicknames(roster, signal);
  signal.throwIfAborted();
  const replay = completeReplayNicknameReview(parsed, roster, approved === null ? [] : approved, manifest);
  if (remember === true && approved !== null) await saveReplayResultCache(scope, manifest, replay, { signal });
  return { replay, bytes: originals.total, fromCache: false };
}

function askForReview(roster, requestId, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const finish = (error, result) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      self.removeEventListener('message', receive);
      if (error) reject(error);
      else resolve(result);
    };
    const receive = ({ data }) => {
      if (data?.type === 'review-result' && data.requestId === requestId) {
        finish(data.ok === true ? null : Error('昵称审核暂不可用。'), data.approvedSlots);
      }
    };
    const abort = () => finish(signal.reason);
    const timer = setTimeout(() => finish(Error('昵称审核超时。')), 25000);
    self.addEventListener('message', receive);
    signal.addEventListener('abort', abort, { once: true });
    self.postMessage({ type: 'review', requestId, roster });
  });
}

async function runWorker({ data }) {
  const signal = AbortSignal.timeout(120000);
  try {
    const result = await prepareBrowserReplay(data, {
      signal,
      onProgress: (progress) => self.postMessage({ type: 'progress', progress }),
      reviewNicknames: (roster) => askForReview(roster, crypto.randomUUID(), signal),
    });
    self.postMessage({ type: 'ready', ...result });
  } catch (reason) {
    const message = reason instanceof Error && !/\p{Cc}/u.test(reason.message)
      ? reason.message : '本机复盘解析失败。';
    self.postMessage({ type: 'error', message });
  } finally {
    self.close();
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.addEventListener('message', runWorker, { once: true });
