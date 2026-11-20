import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createResourceManager } from "../../previews/protection-result/resource-manager.mjs";
import { createModelCache } from "../../previews/protection-result/model-cache.mjs";
const current = "leopard-2a4.0123456789abcdef.zip", old = "leopard-2a4.abcdef0123456789.zip";
function fixture() {
  const disk = new Map([[current, "model"], [old, "old"], ["account.json", "protected"], ["nested", null]]);
  const handle = name => ({ kind: disk.get(name) === null ? "directory" : "file", getFile: async () => new Blob([disk.get(name)]),
    createWritable: async () => ({ write: async bytes => disk.set(name, bytes), close: async () => {} }) });
  const directory = { async *entries() { for (const name of [...disk.keys()]) yield [name, handle(name)]; },
    getFileHandle: async (name, options) => {
      if (!disk.has(name) && !options?.create) throw new DOMException("Missing", "NotFoundError");
      return handle(name);
    },
    removeEntry: async name => { disk.delete(name); } };
  const manifest = { [current]: { size: 5, sha256: createHash("sha256").update("model").digest("hex"), label: "基础模型", contents: "外观与内饰" } };
  return { disk, directory, manifest, manager: createResourceManager(manifest, async () => directory) };
}
test("OPFS inventory distinguishes current and historical packages and totals actual file sizes", async () => {
  const { manager } = fixture(), state = await manager.list();
  assert.equal(state.available, true); assert.equal(state.total, 8);
  assert.deepEqual(state.files.map(file => [file.name, file.current, file.label]), [[current, true, "基础模型"], [old, false, "基础模型"]]);
});
test("individual and full cleanup preserve unknown files and directories and reject traversal", async () => {
  const { manager, disk } = fixture();
  await assert.rejects(manager.remove("../account.json"));
  await manager.remove(current);
  assert(disk.has(old)); assert(!disk.has(current));
  assert.equal(await manager.clear(), 1);
  assert.deepEqual([...disk.keys()], ["account.json", "nested"]);
});
test("unavailable OPFS is reported distinctly and permission failure never reports successful clearing", async () => {
  const manager = createResourceManager({}, async () => { throw Error("Denied"); });
  assert.equal((await manager.list()).available, false);
  await assert.rejects(manager.clear());
});
test("a download started before cleanup still renders but cannot repopulate the deleted cache", async () => {
  const { manager, disk, manifest, directory } = fixture();
  disk.delete(current);
  let release, entered;
  const downloading = new Promise(resolve => { entered = resolve; });
  const network = new Promise(resolve => { release = resolve; });
  const cache = createModelCache(manifest, "https://example.test/", async () => directory, async () => {
    entered(); await network; return new Response("model");
  });
  const pending = cache.read(current);
  await downloading;
  await manager.clear();
  release();
  assert.equal(new TextDecoder().decode(await pending), "model");
  assert.equal(disk.has(current), false);
  assert.equal(cache.stats.stored, 0);
  await cache.read(current);
  assert.equal(disk.has(current), true);
});
