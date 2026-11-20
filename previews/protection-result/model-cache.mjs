export function openModelDirectory() {
  return navigator.storage
    .getDirectory()
    .then((root) => root.getDirectoryHandle("wt-leopard-2a4-exterior-v1", { create: true }));
}

export function createModelCache(
  manifest,
  base,
  openDirectory = openModelDirectory,
  request = fetch,
  { onProgress = () => {} } = {},
) {
  const directory = Promise.resolve()
    .then(openDirectory)
    .catch(() => null);
  const pending = new Map();
  const stats = { local: 0, fetched: 0, stored: 0 };

  async function valid(bytes, expected) {
    if (bytes.byteLength !== expected.size) return false;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return (
      Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("") ===
      expected.sha256
    );
  }

  async function load(name) {
    const revision = cacheRevision();
    const expected = manifest[name];
    const progress = (stage, loaded = 0) =>
      onProgress({ name, stage, loaded, total: expected.size });
    progress("cache");
    const dir = await directory;
    if (!dir) progress("storage-unavailable");
    if (dir) {
      try {
        const file = await (await dir.getFileHandle(name)).getFile();
        if (file.size === expected.size) {
          const bytes = await file.arrayBuffer();
          progress("verify", bytes.byteLength);
          if (await valid(bytes, expected)) {
            stats.local++;
            progress("cached", bytes.byteLength);
            return bytes;
          }
        }
      } catch {}
    }
    progress("download");
    const response = await request(new URL(name, base), {
      credentials: "same-origin",
      redirect: "error",
    });
    if (!response.ok) throw Error(`模型资源无法读取（HTTP ${response.status}）`);
    let bytes;
    if (response.body?.getReader) {
      const reader = response.body.getReader(),
        chunks = [];
      let received = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > expected.size) throw Error("模型资源大小异常");
          chunks.push(value);
          progress("download", received);
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      }
      const joined = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        joined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      bytes = joined.buffer;
    } else {
      bytes = await response.arrayBuffer();
      progress("download", bytes.byteLength);
    }
    progress("verify", bytes.byteLength);
    if (!(await valid(bytes, expected))) throw Error("模型资源校验失败");
    stats.fetched++;
    if (dir) {
      progress("store", bytes.byteLength);
      await withResourceLock(async () => {
        if (revision !== cacheRevision()) return;
        let writer;
        try {
          writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
          await writer.write(bytes);
          await writer.close();
          stats.stored++;
          globalThis.dispatchEvent?.(new Event("wt-protection-cache-update"));
        } catch {
          if (writer) await writer.abort().catch(() => {});
          progress("store-failed", bytes.byteLength);
        }
      });
    }
    progress("ready", bytes.byteLength);
    return bytes;
  }

  function read(name) {
    if (!Object.hasOwn(manifest, name)) throw Error("未知模型资源");
    if (!pending.has(name))
      pending.set(
        name,
        load(name).finally(() => pending.delete(name)),
      );
    return pending.get(name);
  }
  return { read, stats };
}
import { cacheRevision, withResourceLock } from "./resource-storage.mjs";
