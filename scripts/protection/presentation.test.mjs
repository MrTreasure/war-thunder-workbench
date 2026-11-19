import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import {
  visualVerdict,
  intersectedInternals,
} from "../../previews/protection-result/presentation.mjs";

test("entry armor and full path verdicts remain distinct when the rear layer stops a shell", () => {
  const analysis = {
    status: "stopped",
    layers: [
      { penetrated: true, members: [{ node: "front" }] },
      { penetrated: false, members: [{ node: "engine" }] },
    ],
  };
  assert.equal(visualVerdict(analysis, "entry"), "penetrated");
  assert.equal(visualVerdict(analysis, "path"), "stopped");
  assert.deepEqual(
    intersectedInternals(analysis, { front: { internal: false }, engine: { internal: true } }),
    ["engine"],
  );
  assert.equal(visualVerdict({ status: "unsupported", layers: [] }), "unknown");
});
test("analysis worker serves real model hits and cancellable map requests in a separate thread", async (t) => {
  const worker = new Worker(new URL("./test-support/worker-harness.mjs", import.meta.url));
  t.after(() => worker.terminate());
  const messages = [],
    waiters = [];
  worker.on("message", (m) => {
    messages.push(m);
    for (const w of [...waiters])
      if (w.filter(m)) {
        waiters.splice(waiters.indexOf(w), 1);
        clearTimeout(w.timer);
        w.resolve(m);
      }
  });
  const wait = (filter) =>
    new Promise((resolve, reject) => {
      const w = {
        filter,
        resolve,
        timer: setTimeout(() => reject(Error("Worker response timeout")), 10000),
      };
      waiters.push(w);
    });
  let pending = wait((m) => m.type === "ready");
  worker.postMessage({
    type: "init",
    data: JSON.parse(readFileSync(new URL("../../data/protection-analysis.json", import.meta.url))),
  });
  await pending;
  pending = wait((m) => m.type === "hit");
  worker.postMessage({
    type: "hit",
    id: 1,
    revision: 1,
    shot: true,
    shell: "120mm_dm23",
    distance: 500,
    origin: [15, 1, 0],
    direction: [-1, 0, 0],
  });
  const hit = await pending;
  assert(hit.first);
  assert(hit.analysis.layers.length);
  assert.equal(hit.revision, 1);
  pending = wait((m) => m.type === "map");
  worker.postMessage({
    type: "map",
    revision: 2,
    width: 16,
    height: 20,
    shell: "120mm_dm23",
    distance: 500,
    criterion: "entry",
    origin: [15, 1, 0],
    corner: [-1, 0.1, -0.1],
    dx: [0, 0, 0.2],
    dy: [0, -0.2, 0],
  });
  const map = await pending;
  assert.equal(map.pixels.length, map.width * map.count * 4);
  assert(map.pixels.some((v) => v > 0));
  worker.postMessage({ type: "cancel" });
  pending = wait((m) => m.type === "hit" && m.id === 3);
  worker.postMessage({
    type: "hit",
    id: 3,
    revision: 3,
    shot: false,
    shell: "120mm_dm13",
    distance: 1000,
    origin: [15, 1, 0],
    direction: [-1, 0, 0],
  });
  await pending;
  assert(!messages.some((m) => m.type === "error"));
});
