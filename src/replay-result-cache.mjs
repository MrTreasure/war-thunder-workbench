const directoryName = "wt-browser-replay-results-v1";
const legacyDirectoryName = "wt-browser-wrpl-v1";
const resultFile = "result.json.gz";
const legacyPartPattern = /^[a-f0-9]{16}-\d{4}\.wrpl$/u;
const hex = /^[a-f0-9]{64}$/u;
const sessionPattern = /^[a-f0-9]{16}$/u;
const slotPattern = /^(?:0|[1-9]\d{0,2})$/u;
const maxGzipBytes = 24 * 1024 * 1024;
export const maxReplayJsonBytes = 96 * 1024 * 1024;

export function replayPartManifest(session, hashes) {
  if (typeof session !== "string" || !sessionPattern.test(session) || !Array.isArray(hashes) ||
      hashes.length < 2 || hashes.length > 120 ||
      Array.from(hashes).some((digest) => typeof digest !== "string" || !hex.test(digest)))
    throw Error("无效的录像分段清单。");
  return { session, hashes: [...hashes] };
}

function cacheIdentity(manifest) {
  if (manifest.hashes !== undefined) return replayPartManifest(manifest.session, manifest.hashes);
  if (!sessionPattern.test(manifest.session) || !Number.isInteger(manifest.partCount) ||
      manifest.partCount < 2 || manifest.partCount > 120) throw Error("无效的录像分段清单。");
  if (manifest.revision !== undefined && !sessionPattern.test(manifest.revision)) throw Error("录像解析器版本无效。");
  return { session: manifest.session, partCount: manifest.partCount,
    ...(manifest.revision ? { revision: manifest.revision } : {}) };
}

export async function replayCacheScope(accountId) {
  if (typeof accountId !== "string" || !accountId.trim()) return "";
  try {
    const bytes = new TextEncoder().encode(accountId);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const isReplaySlot = (slot) => slotPattern.test(slot) && Number(slot) <= 255;
export const isReplayNickname = (name) => typeof name === "string" && name.length <= 160 &&
  !!name.trim() && [...name].length <= 80 && !/\p{Cc}/u.test(name);
export const replayAlias = (slot) => `玩家 #${Number(slot) + 1}`;

const int = Number.isSafeInteger;
const nonnegative = (value) => int(value) && value >= 0;
const identifier = (value) => typeof value === "string" && value.length <= 256 && !/\p{Cc}/u.test(value);
const optional = (validate) => (value) => value == null || validate(value);

function fields(source, schema) {
  if (!isRecord(source)) throw Error("录像结果结构无效。");
  const result = {};
  for (const [key, validate] of Object.entries(schema)) {
    const value = source[key];
    if (!validate(value)) throw Error("录像结果结构无效。");
    if (value !== undefined) result[key] = value;
  }
  return result;
}

const metadata = {
  session: (value) => typeof value === "string" && sessionPattern.test(value),
  partCount: (value) => int(value) && value >= 2 && value <= 120,
  duration: (value) => int(value) && value > 0 && value <= 7_200_000,
  hasResults: (value) => value === true,
  level: identifier, mission: identifier, localization: optional(identifier),
  version: optional(nonnegative), start: optional(nonnegative),
  groundSamples: optional(nonnegative), airSamples: optional(nonnegative),
};
const trackFields = {
  key: identifier, model: identifier, air: (value) => typeof value === "boolean",
  uid: optional(int), slot: int, end: optional(nonnegative),
};
const killFields = {
  time: nonnegative, killer: int, victim: int, from: optional(identifier), to: optional(identifier),
  weapon: optional(identifier), model: optional(identifier), targetModel: optional(identifier),
};
const eventKinds = new Set(['shot', 'contact', 'critical', 'fire', 'severe', 'double', 'multi', 'award', 'capture']);
const eventFields = {
  time: nonnegative, kind: (value) => eventKinds.has(value), player: (value) => nonnegative(value) && value <= 255,
  first: optional(nonnegative), second: optional(nonnegative), model: optional(identifier), award: optional(identifier), count: optional(nonnegative),
};
const rowFields = Object.fromEntries(["score", "airKills", "groundKills", "assists", "captures", "deaths"]
  .map((key) => [key, nonnegative]));

export function projectReviewedReplay(source, manifest) {
  const result = fields(source, metadata);
  if ((manifest && (result.session !== manifest.session || result.partCount !== (manifest.hashes?.length ?? manifest.partCount))) ||
      !isRecord(source.teams) || !isRecord(source.players) ||
      !Array.isArray(source.tracks) || !source.tracks.length || source.tracks.length > 256 ||
      (source.kills !== null && (!Array.isArray(source.kills) || source.kills.length > 20_000)))
    throw Error("录像结果结构无效。");

  const roster = Object.entries(source.teams);
  if (!roster.length || roster.length > 64 || Object.keys(source.players).length !== roster.length)
    throw Error("录像名单无效。");
  result.teams = {};
  result.players = {};
  for (const [slot, team] of roster) {
    const player = source.players[slot];
    if (!isReplaySlot(slot) || ![1, 2].includes(team) || !isRecord(player) || player.team !== team ||
        !isReplayNickname(player.name)) throw Error("录像名单无效。");
    result.teams[slot] = team;
    result.players[slot] = { team, name: player.name,
      ...(typeof player.focusKey === 'string' && hex.test(player.focusKey) ? { focusKey: player.focusKey } : {}),
      ...(player.statsQueryable === true && player.name !== replayAlias(slot) ? { statsQueryable: true } : {}) };
  }

  let remaining = 1_500_000;
  result.tracks = source.tracks.map((track) => {
    const projected = fields(track, trackFields);
    if (!Array.isArray(track.points) || !track.points.length || track.points.length > remaining)
      throw Error("录像轨迹超出限制。");
    remaining -= track.points.length;
    projected.points = track.points.map((point) => {
      if (!isRecord(point) || !nonnegative(point.Time) || !Number.isFinite(point.X) ||
          (point.Y !== undefined && !Number.isFinite(point.Y)) || !Number.isFinite(point.Z))
        throw Error("录像坐标无效。");
      return { Time: point.Time, X: point.X, ...(point.Y === undefined ? {} : { Y: point.Y }), Z: point.Z };
    });
    return projected;
  });
  result.kills = (source.kills ?? []).map((kill) => fields(kill, killFields));
  if (source.events !== undefined) {
    if (!Array.isArray(source.events) || source.events.length > 20_000) throw Error('录像事件超出限制。');
    result.events = source.events.map((event) => fields(event, eventFields));
  }
  if (source.final == null) {
    result.final = null;
  } else {
    if (!isRecord(source.final) || Object.keys(source.final).length !== roster.length)
      throw Error("录像战绩无效。");
    result.final = Object.fromEntries(roster.map(([slot]) => [slot, fields(source.final[slot], rowFields)]));
  }
  return result;
}

async function optionalHandle(parent, method, name, create = false) {
  try {
    return await parent[method](name, { create });
  } catch (error) {
    if (error?.name === "NotFoundError") return null;
    throw error;
  }
}

const validScope = (scope) => typeof scope === "string" && hex.test(scope);
const storageAvailable = () => typeof globalThis.navigator?.storage?.getDirectory === "function";

async function folderFor(scope, name, create = false) {
  if (!validScope(scope) || !storageAvailable()) return null;
  const root = await navigator.storage.getDirectory();
  const directory = await optionalHandle(root, "getDirectoryHandle", name, create);
  return directory && optionalHandle(directory, "getDirectoryHandle", scope, create);
}

async function withLock(name, scope, signal, run) {
  signal?.throwIfAborted();
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`${name}:${scope}`, signal ? { signal } : {}, run) : run();
}

async function removeFile(folder, name) {
  try {
    await folder.removeEntry(name);
  } catch (error) {
    if (error?.name !== "NotFoundError") throw error;
  }
}

export async function purgeLegacyReplayParts(scope, signal) {
  if (!validScope(scope) || !storageAvailable()) return;
  await withLock(legacyDirectoryName, scope, signal, async () => {
    const folder = await folderFor(scope, legacyDirectoryName);
    if (!folder) return;
    for await (const handle of folder.values()) {
      signal?.throwIfAborted();
      if (handle.kind === "file" && legacyPartPattern.test(handle.name)) await removeFile(folder, handle.name);
    }
  });
}

export async function inspectReplayResultCache(scope) {
  if (!validScope(scope) || !storageAvailable()) return null;
  const folder = await folderFor(scope, directoryName);
  const handle = folder && await optionalHandle(folder, "getFileHandle", resultFile);
  return handle ? { count: 1, bytes: (await handle.getFile()).size } : { count: 0, bytes: 0 };
}

export async function clearReplayResultCache(scope) {
  if (!validScope(scope) || !storageAvailable()) return;
  await withLock(directoryName, scope, undefined, async () => {
    const folder = await folderFor(scope, directoryName);
    if (folder) await removeFile(folder, resultFile);
  });
}

export async function readBoundedChunks(stream, limit, signal, errorMessage) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) return { chunks, total };
      total += value.byteLength;
      if (total > limit) throw Error(errorMessage);
      chunks.push(value);
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

const packetVersion = (identity) => identity.hashes ? 1 : 3;

async function readResult(folder, scope, manifest, signal) {
  const handle = folder && await optionalHandle(folder, "getFileHandle", resultFile);
  if (!handle) return null;
  const file = await handle.getFile();
  if (file.size < 1 || file.size > maxGzipBytes) return null;
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  const { chunks } = await readBoundedChunks(stream, maxReplayJsonBytes, signal, "复盘缓存解压超出限制。");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const json = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join("") + decoder.decode();
  const packet = JSON.parse(json);
  if (packet?.version !== packetVersion(manifest) || packet.scope !== scope || packet.session !== manifest.session) return null;
  if (manifest.hashes ? !Array.isArray(packet.hashes) || packet.hashes.length !== manifest.hashes.length ||
      !manifest.hashes.every((digest, index) => packet.hashes[index] === digest) :
    (packet.partCount !== manifest.partCount || packet.revision !== manifest.revision)) return null;
  return projectReviewedReplay(packet.replay, manifest);
}

export async function readReplayResultCache(scope, manifest, signal) {
  if (!validScope(scope) || !storageAvailable()) return null;
  try {
    const identity = cacheIdentity(manifest);
    return await readResult(await folderFor(scope, directoryName), scope, identity, signal);
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

export async function saveReplayResultCache(scope, manifest, replay, { signal, replace = false } = {}) {
  if (!validScope(scope) || !storageAvailable()) return false;
  try {
    const identity = cacheIdentity(manifest);
    return await withLock(directoryName, scope, signal, async () => {
      const folder = await folderFor(scope, directoryName, !replace);
      if (!folder) return false;
      const safe = projectReviewedReplay(replay, identity);
      if (replace) {
        const prior = await readResult(folder, scope, identity, signal);
        if (!prior) return false;
        for (const [slot, player] of Object.entries(safe.players)) {
          if (prior.players[slot]?.name !== player.name) player.name = replayAlias(slot);
        }
        await removeFile(folder, resultFile);
      }
      const json = JSON.stringify({ version: packetVersion(identity), scope, ...identity, replay: safe });
      if (json.length > maxReplayJsonBytes) return false;
      const bytes = new TextEncoder().encode(json);
      if (bytes.byteLength > maxReplayJsonBytes) return false;
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
      const { chunks } = await readBoundedChunks(stream, maxGzipBytes, signal, "复盘缓存压缩后超出限制。");
      signal?.throwIfAborted();
      const previous = await optionalHandle(folder, "getFileHandle", resultFile);
      const handle = previous ?? await folder.getFileHandle(resultFile, { create: true });
      let writable;
      try {
        writable = await handle.createWritable();
        await writable.write(new Blob(chunks));
        signal?.throwIfAborted();
        await writable.close();
      } catch (error) {
        await writable?.abort().catch(() => {});
        if (!previous) await removeFile(folder, resultFile).catch(() => {});
        throw error;
      }
      return true;
    });
  } catch {
    signal?.throwIfAborted();
    return false;
  }
}
