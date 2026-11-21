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
  pending = wait((m) => m.type === "map" && m.texels.some((v, index) => index % 4 === 0 && v > 0));
  worker.postMessage({
    type: "map",
    revision: 2,
    shell: "120mm_dm23",
    distance: 500,
  });
  const map = await pending;
  assert.equal(map.texels.length, map.frame.width * (map.completed - map.row) * 4);
  assert(map.frame.width * map.frame.height <= 20000);
  assert(map.completed < map.frame.height);
  worker.postMessage({ type: "cancel", scope: "map" });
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
  assert(!messages.some((m) => m.type === "map" && m.completed === m.frame.height));
});
