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
const { beginTreePinch, updateTreePinch, treePinchScroll } = await import(
  "data:text/javascript;base64," + Buffer.from(code).toString("base64")
);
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
assert.equal(updateTreePinch(start, { x: 0, y: 0 }, { x: 1, y: 0 }).zoom, 0.5);
assert.equal(beginTreePinch(1, origin, { x: 1, y: 1 }, { x: 1, y: 1 }), null);
assert.equal(beginTreePinch(0, origin, { x: 1, y: 1 }, { x: 5, y: 5 }), null);
assert.equal(updateTreePinch(start, { x: NaN, y: 0 }, { x: 10, y: 0 }), null);
console.log(
  "Tree gestures verified: pinch anchor, moving midpoint, centered canvas, zoom bounds and invalid touches.",
);
