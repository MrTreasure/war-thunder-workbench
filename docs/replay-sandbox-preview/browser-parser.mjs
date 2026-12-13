import { isReplayNickname, isReplaySlot, maxReplayJsonBytes, projectReviewedReplay, readBoundedChunks, replayAlias, replayPartManifest } from '../../src/replay-result-cache.mjs';

const host = 'https://wt-replays-cdnnow.cdn.gaijin.net';
const partLimit = 12 * 1024 * 1024;
const replayLimit = 96 * 1024 * 1024;

export async function contentHash(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function readBoundedBytes(stream, limit, signal, errorMessage) {
  const { chunks, total } = await readBoundedChunks(stream, limit, signal, errorMessage);
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

const officialPartURL = (session, index) => `${host}/${session}/${String(index).padStart(4, '0')}.wrpl`;

async function downloadPart(url, digest, signal) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]) });
  if (response.status !== 200 || !response.body || Number(response.headers.get('Content-Length')) > partLimit) {
    void response.body?.cancel().catch(() => {});
    throw Error('官方录像分段不可用或超出大小限制。');
  }
  const bytes = await readBoundedBytes(response.body, partLimit, signal, '官方录像分段超出大小限制。');
  if (!bytes.byteLength || (digest !== undefined && await contentHash(bytes) !== digest))
    throw Error('官方录像分段校验失败。');
  return bytes;
}

export async function loadOriginalReplay({ session, hashes, signal, onProgress = () => {} }) {
  const manifest = replayPartManifest(session, hashes);
  return downloadReplayParts(manifest.hashes.map((digest, index) => ({ url: officialPartURL(session, index), digest })), signal, onProgress);
}

export function officialReplayManifest(session, parts) {
  if (typeof session !== 'string' || !/^[a-f0-9]{16}$/u.test(session) || !Array.isArray(parts) ||
      parts.length < 2 || parts.length > 120 ||
      Array.from(parts).some((part, index) => part?.index !== index || part?.url !== officialPartURL(session, index)))
    throw Error('官方录像分段清单无效。');
  return { session, partCount: parts.length };
}

export async function loadOfficialReplay({ session, parts, signal, onProgress = () => {} }) {
  officialReplayManifest(session, parts);
  return downloadReplayParts(parts.map(({ url }) => ({ url })), signal, onProgress);
}

async function downloadReplayParts(entries, signal, onProgress) {
  const controller = new AbortController();
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const parts = new Array(entries.length);
  let cursor = 0, total = 0, complete = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(3, parts.length) }, async () => {
      while (cursor < parts.length) {
        const index = cursor++;
        combined.throwIfAborted();
        const { url, digest } = entries[index];
        const bytes = await downloadPart(url, digest, combined);
        combined.throwIfAborted();
        total += bytes.byteLength;
        if (total > replayLimit) throw Error('录像超出浏览器解析大小限制。');
        parts[index] = bytes;
        onProgress({ complete: ++complete, count: parts.length, bytes: total, cached: 0 });
      }
    }));
  } catch (reason) {
    controller.abort();
    parts.length = 0;
    throw reason;
  }
  return { parts, total };
}

export async function decodeOriginalReplay({ session, parts, module, dictionary }) {
  const go = new globalThis.Go();
  const instance = await WebAssembly.instantiate(module, go.importObject);
  let output;
  globalThis.wtReplayInput = { session, parts, dictionary };
  globalThis.wtReplayComplete = (ok, data) => { output = { ok, data }; };
  try {
    await go.run(instance);
    if (!output?.ok || !output.data?.byteLength || output.data.byteLength > maxReplayJsonBytes)
      throw Error('录像无法解码或超出浏览器解析限制。');
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(output.data));
    } catch {
      throw Error('录像无法解码或超出浏览器解析限制。');
    }
    if (parsed?.session !== session || parsed.partCount !== parts.length || !parsed.hasResults ||
        !Array.isArray(parsed.tracks) || !parsed.tracks.length || parsed.tracks.length > 256 ||
        !Number.isSafeInteger(parsed.duration) || parsed.duration <= 0 || parsed.duration > 7_200_000)
      throw Error('录像无效、未结束或任务暂不支持。');
    return parsed;
  } finally {
    delete globalThis.wtReplayInput;
    delete globalThis.wtReplayComplete;
  }
}

export function replayNicknameBatch(parsed) {
  const roster = Object.entries(parsed.teams ?? {});
  if (!roster.length || roster.length > 64) throw Error('录像名单无效。');
  return roster.map(([slot, team]) => {
    const nickname = parsed.names?.[slot];
    if (!isReplaySlot(slot) || ![1, 2].includes(team) || !isReplayNickname(nickname))
      throw Error('录像名单无效。');
    return { slot: Number(slot), nickname };
  });
}

function approvedNicknames(roster, approvedSlots) {
  if (!Array.isArray(approvedSlots) || new Set(approvedSlots).size !== approvedSlots.length ||
      Array.from(approvedSlots).some((slot) => !roster.some((player) => player.slot === slot)))
    throw Error('昵称审核结果无效。');
  const approved = new Set(approvedSlots);
  return new Map(roster.filter(({ slot }) => approved.has(slot)).map(({ slot, nickname }) => [slot, nickname]));
}

export function completeReplayNicknameReview(parsed, roster, approvedSlots, manifest) {
  const approved = approvedNicknames(roster, approvedSlots);
  return projectReviewedReplay({ ...parsed, players: Object.fromEntries(roster.map(({ slot }) => [slot, {
    team: parsed.teams[slot], name: approved.get(slot) ?? replayAlias(slot),
    focusKey: parsed.focusKeys?.[slot],
    ...(approved.has(slot) ? {statsQueryable:true} : {}),
  }])) }, manifest);
}

export function cachedReplayNicknameBatch(replay) {
  return Object.entries(replay.players).flatMap(([slot, player]) => player.name === replayAlias(slot)
    ? [] : [{ slot: Number(slot), nickname: player.name }]);
}

export function completeCachedReplayNicknameReview(replay, roster, approvedSlots) {
  const approved = approvedNicknames(roster, approvedSlots);
  return { ...replay, players: Object.fromEntries(Object.entries(replay.players).map(([slot, player]) => [slot, {
    team: player.team, name: approved.get(Number(slot)) ?? replayAlias(slot),
    ...(player.focusKey ? {focusKey:player.focusKey} : {}),
    ...(approved.has(Number(slot)) ? {statsQueryable:true} : {}),
  }])) };
}
