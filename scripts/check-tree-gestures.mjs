import assert from "node:assert/strict";
import { build } from "vite";
import { resolve } from "node:path";

const result = await build({
  configFile: false,
  logLevel: "silent",
  build: { write: false, lib: { entry: resolve("src/tree-pinch.ts"), formats: ["es"] } },
});
const code = (Array.isArray(result) ? result[0] : result).output.find(
  (item) => item.type === "chunk",
).code;
const {
  beginTreePinch,
  updateTreePinch,
  treePinchScroll,
  fitTreeZoom,
  stepTreeZoom,
  createTreePinchQueue,
} = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const origin = { x: 100, y: 200 };
const start = beginTreePinch(1, origin, { x: 150, y: 250 }, { x: 250, y: 250 });
assert.deepEqual(start.anchor, { x: 100, y: 50 });
const enlarged = updateTreePinch(start, { x: 135, y: 290 }, { x: 265, y: 290 });
assert.equal(enlarged.zoom, 1.3);
assert.deepEqual(treePinchScroll(enlarged, origin, { x: 100, y: 80 }), { x: 130, y: 55 });
// The tree origin moves when a smaller canvas becomes centered in the viewport.
assert.deepEqual(treePinchScroll(enlarged, { x: 120, y: 200 }, { x: 100, y: 80 }), {
  x: 150,
  y: 55,
});
const moved = updateTreePinch(start, { x: 170, y: 260 }, { x: 270, y: 260 });
assert.equal(moved.zoom, 1);
assert.deepEqual(treePinchScroll(moved, origin, { x: 100, y: 80 }), { x: 80, y: 70 });
assert.equal(updateTreePinch(start, { x: 0, y: 0 }, { x: 900, y: 0 }).zoom, 1.4);
assert.equal(updateTreePinch(start, { x: 0, y: 0 }, { x: 1, y: 0 }).zoom, 0.1);
const halfScale = beginTreePinch(0.5, origin, { x: 0, y: 0 }, { x: 100, y: 0 });
assert.equal(updateTreePinch(halfScale, { x: 0, y: 0 }, { x: 50, y: 0 }).zoom, 0.25);
assert.equal(fitTreeZoom(360, 1680), 0.2, "Phone overview must fit below the old 50% floor");
assert.equal(fitTreeZoom(2400, 1680), 1);
assert.equal(fitTreeZoom(20, 3000), 0.1);
assert.equal(stepTreeZoom(0.16, -0.1), 0.1);
assert.equal(stepTreeZoom(0.16, 0.1), 0.26);
const frames = new Map();
let next = 0;
const applied = [];
const queue = createTreePinchQueue((view) => applied.push(view), {
  request(callback) {
    const id = next++;
    frames.set(id, callback);
    return id;
  },
  cancel(id) {
    frames.delete(id);
  },
});
queue.push(enlarged);
queue.push(moved);
assert.equal(frames.size, 1, "Rapid touchmoves share one frame");
queue.flush();
assert.deepEqual(applied, [moved], "Lifting fingers commits the final touchmove before RAF runs");
assert.equal(frames.size, 0);
queue.flush();
assert.equal(applied.length, 1, "The final touchmove is never applied twice");
queue.push(enlarged);
queue.clear();
assert.equal(frames.size, 0, "Cancellation and changing touch pairs discard stale frames");
assert.equal(applied.length, 1);
assert.equal(beginTreePinch(1, origin, { x: 1, y: 1 }, { x: 1, y: 1 }), null);
assert.equal(beginTreePinch(0, origin, { x: 1, y: 1 }, { x: 5, y: 5 }), null);
assert.equal(updateTreePinch(start, { x: NaN, y: 0 }, { x: 10, y: 0 }), null);
console.log(
  "Tree gestures verified: pinch anchor, moving midpoint, centered canvas, zoom bounds and invalid touches.",
);
