const directoryName = "wt-replay-preview-v1";
const cacheLimit = 12 * 1024 * 1024;
const assetPattern = /^replay-packet\.[a-f0-9]{16}\.txt$/u;

async function directory(create = false) {
  if (typeof navigator.storage?.getDirectory !== "function") return null;
  const root = await navigator.storage.getDirectory();
  try {
    return await root.getDirectoryHandle(directoryName, { create });
  } catch (error) {
    if (error?.name === "NotFoundError") return null;
    throw error;
  }
}

async function entries(folder) {
  const files = [];
  for await (const handle of folder.values()) {
    if (handle.kind !== "file" || !assetPattern.test(handle.name)) continue;
    const file = await handle.getFile();
    files.push({ name: handle.name, bytes: file.size, time: file.lastModified });
  }
  return files;
}

export async function inspectReplayPreviewCache() {
  if (typeof navigator.storage?.getDirectory !== "function") return null;
  const folder = await directory();
  const files = folder ? await entries(folder) : [];
  return { count: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0) };
}

export async function clearReplayPreviewCache() {
  const folder = await directory();
  if (!folder) return;
  for (const file of await entries(folder)) await folder.removeEntry(file.name);
}

async function readVerified(blob, expectedBytes, digest) {
  if (blob.size !== expectedBytes) return null;
  const contents = await blob.arrayBuffer();
  const actual = await crypto.subtle.digest("SHA-256", contents);
  const hex = Array.from(new Uint8Array(actual), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex === digest ? contents : null;
}

export async function loadReplayPreviewPacket(url, expectedBytes, digest) {
  const name = url.pathname.split("/").at(-1);
  if (url.origin !== location.origin || !assetPattern.test(name) ||
      !/^[a-f0-9]{64}$/u.test(digest) || !name.includes(digest.slice(0, 16)) ||
      !Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > cacheLimit)
    throw Error("复盘包标识无效。");
  try {
    const folder = await directory();
    const file = folder && await (await folder.getFileHandle(name)).getFile();
    const hit = file && await readVerified(file, expectedBytes, digest);
    if (hit) return new TextDecoder().decode(hit);
  } catch {}
  const response = await fetch(url, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.body) throw Error("复盘包暂时无法下载。");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(expectedBytes);
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (offset + value.byteLength > bytes.byteLength) {
      await reader.cancel();
      throw Error("复盘包大小不符。");
    }
    bytes.set(value, offset);
    offset += value.byteLength;
  }
  const verified = offset === expectedBytes && await readVerified(new Blob([bytes]), expectedBytes, digest);
  if (!verified) throw Error("复盘包完整性校验失败。");
  return new TextDecoder().decode(verified);
}

export async function saveReplayPreviewPacket(digest, packet) {
  if (!/^[a-f0-9]{64}$/u.test(digest) || packet.length > cacheLimit) return;
  const name = `replay-packet.${digest.slice(0, 16)}.txt`;
  try {
    const folder = await directory(true);
    if (!folder) return;
    const files = await entries(folder);
    if (files.some((file) => file.name === name && file.bytes === packet.length) &&
        await readVerified(await (await folder.getFileHandle(name)).getFile(), packet.length, digest)) return;
    let remaining = packet.length + files.reduce((sum, file) => sum + (file.name === name ? 0 : file.bytes), 0);
    for (const file of files.sort((first, second) => first.time - second.time)) {
      if (remaining <= cacheLimit) break;
      if (file.name === name) continue;
      await folder.removeEntry(file.name);
      remaining -= file.bytes;
    }
    const handle = await folder.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(packet);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  } catch {
    return;
  }
}
