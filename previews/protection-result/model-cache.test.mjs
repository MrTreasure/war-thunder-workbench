import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createModelCache } from "./model-cache.mjs";

function fixture() {
  const body = "texture";
  const manifest = {
    texture: { size: body.length, sha256: createHash("sha256").update(body).digest("hex") },
  };
  const disk = new Map();
  const directory = {
    async getFileHandle(name, options) {
      if (!disk.has(name) && !options?.create) throw Error("not found");
      return {
        getFile: () => new Blob([disk.get(name)]),
        createWritable: () => ({
          write(bytes) {
            disk.set(name, bytes);
          },
          close() {},
        }),
      };
    },
  };
  const open = (dir = () => directory, fetcher = () => new Response(body)) =>
    createModelCache(manifest, "https://example.test/", dir, fetcher);
  return { open, disk };
}

test("cold load deduplicates; new page instance reads verified OPFS without network", async () => {
  const { open } = fixture();
  const cold = open();
  await Promise.all([cold.read("texture"), cold.read("texture")]);
  assert.deepEqual(cold.stats, { local: 0, stored: 1, fetched: 1 });
  const warm = open(undefined, () => {
    throw Error("offline");
  });
  await warm.read("texture");
  assert.equal(warm.stats.local, 1);
});
test("same-length corrupt cache is fetched and repaired", async () => {
  const { open, disk } = fixture();
  disk.set("texture", "damaged");
  const cold = open();
  await cold.read("texture");
  assert.equal(cold.stats.stored, 1);
  const warm = open();
  await warm.read("texture");
  assert.equal(warm.stats.local, 1);
});
test("unavailable storage or write quota does not block verified bytes", async () => {
  const { open } = fixture();
  for (const dir of [
    () => {
      throw Error("blocked");
    },
    () => ({
      getFileHandle() {
        throw Error("quota");
      },
    }),
  ]) {
    const cache = open(dir);
    assert.equal((await cache.read("texture")).byteLength, 7);
    assert.equal(cache.stats.stored, 0);
  }
});
test("invalid network bytes are not persisted, unknown resources are refused", async () => {
  const { open, disk } = fixture();
  const cache = open(undefined, () => new Response("damaged"));
  await assert.rejects(cache.read("texture"));
  assert.equal(disk.size, 0);
  assert.throws(() => cache.read("../other"));
});

test("download progress reports actual streamed bytes and distinguishes verification", async () => {
  const bytes = new TextEncoder().encode("texture"),
    events = [];
  const manifest = {
    texture: { size: 7, sha256: createHash("sha256").update(bytes).digest("hex") },
  };
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 3));
      controller.enqueue(bytes.slice(3));
      controller.close();
    },
  });
  const cache = createModelCache(
    manifest,
    "https://example.test/",
    () => null,
    () => new Response(body),
    { onProgress: (event) => events.push(event) },
  );
  assert.equal((await cache.read("texture")).byteLength, 7);
  assert.deepEqual(
    events.filter((e) => e.stage === "download").map((e) => e.loaded),
    [0, 3, 7],
  );
  assert.equal(events.at(-1).stage, "ready");
  assert(events.some(event => event.stage === "verify"));
  assert(events.every((e) => e.total === 7));
});
