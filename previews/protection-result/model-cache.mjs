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
    const expected = manifest[name];
    const dir = await directory;
    if (dir) {
      try {
        const file = await (await dir.getFileHandle(name)).getFile();
        if (file.size === expected.size) {
          const bytes = await file.arrayBuffer();
          if (await valid(bytes, expected)) {
            stats.local++;
            return bytes;
          }
        }
      } catch {}
    }
    const response = await request(new URL(name, base), {
      credentials: "same-origin",
      redirect: "error",
    });
    if (!response.ok) throw Error("模型资源无法读取");
    const bytes = await response.arrayBuffer();
    if (!(await valid(bytes, expected))) throw Error("模型资源校验失败");
    stats.fetched++;
    if (dir) {
      let writer;
      try {
        writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writer.write(bytes);
        await writer.close();
        stats.stored++;
      } catch {
        if (writer) await writer.abort().catch(() => {});
      }
    }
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
