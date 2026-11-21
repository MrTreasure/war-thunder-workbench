import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compileCollision,
  traceContacts,
  transformPoint,
  mirrorZ,
  contactIntervals,
} from "../../previews/protection-result/geometry.mjs";
const identity = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, 0],
];
const plate = (name, z) => ({
  name,
  kind: "Mesh",
  behavior: 1,
  transform: identity,
  positions: [
    [-1, -1, z],
    [1, -1, z],
    [1, 1, z],
    [-1, 1, z],
  ],
  indices: [0, 1, 2, 0, 2, 3],
});
test("glTF camera rays map to the original Dagor side exactly once", () => {
  const hits = traceContacts(
    compileCollision([plate("original-left", 2)]),
    mirrorZ([0, 0, -5]),
    mirrorZ([0, 0, 1]),
  );
  assert.equal(hits.length, 1);
  assert.deepEqual(mirrorZ(hits[0].point), [0, 0, -2]);
});
test("shared triangle edge is one contact; spaced surfaces stay distinct and sorted", () => {
  const nodes = compileCollision([plate("rear", 0), plate("front", 2)]);
  const hits = traceContacts(nodes, [0, 0, 4], [0, 0, -2]);
  assert.deepEqual(
    hits.map((hit) => [hit.node, hit.distance, hit.incidenceDegrees]),
    [
      ["front", 2, 0],
      ["rear", 4, 0],
    ],
  );
});
test("rotated and translated source transforms preserve the contact angle", () => {
  const node = plate("angled", 0);
  const k = Math.SQRT1_2;
  node.transform = [
    [k, 0, -k],
    [0, 1, 0],
    [k, 0, k],
    [0, 0, 2],
  ];
  const hits = traceContacts(compileCollision([node]), [0, 0, 5], [0, 0, -1]);
  assert.equal(hits.length, 1);
  assert(Math.abs(hits[0].incidenceDegrees - 45) < 1e-10);
  assert.deepEqual(transformPoint([0, 0, 0], node.transform), [0, 0, 2]);
});
test("parallel rays, behind-origin geometry and disabled nodes are not contacts", () => {
  const node = plate("disabled", 3);
  node.behavior = 2;
  const nodes = compileCollision([plate("behind", 0), node]);
  assert.equal(traceContacts(nodes, [0, 0, 1], [0, 0, 1]).length, 0);
  assert.equal(traceContacts(nodes, [0, 0, 1], [1, 0, 0]).length, 0);
});
test("invalid source geometry and ray vectors fail explicitly", () => {
  const node = plate("invalid", 0);
  node.indices[0] = 99;
  assert.throws(() => compileCollision([node]));
  assert.throws(() => traceContacts([], [0, 0, 0], [0, 0, 0]));
  assert.throws(() => traceContacts([], [NaN, 0, 0], [0, 0, 1]));
});
test("entry and exit contacts pair per node without treating open surfaces as solids", () => {
  const hit = (node, distance, facing) => ({ node, distance, facing });
  const intervals = contactIntervals([
    hit("a", 1, "front"),
    hit("b", 2, "front"),
    hit("a", 3, "back"),
    hit("c", 4, "back"),
  ]);
  assert.deepEqual(
    intervals.map((x) => [x.node, x.traversedMetres, x.reason]),
    [
      ["a", 2, null],
      ["b", null, "missing-exit"],
      ["c", null, "missing-entry"],
    ],
  );
  const repeated = contactIntervals([
    hit("a", 1, "front"),
    hit("a", 2, "front"),
    hit("a", 3, "back"),
  ]);
  assert.deepEqual(
    repeated.map((x) => x.traversedMetres),
    [null, 1],
  );
});
test("mirrored node transforms preserve source normal orientation for entry and exit", () => {
  const node = plate("mirrored", 0);
  node.transform = [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 0],
  ];
  const hits = traceContacts(compileCollision([node]), [0, 0, 1], [0, 0, -1]);
  assert.equal(hits[0].facing, "front");
  assert.equal(hits[0].normal[2], 1);
  node.transform = [
    [0, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 0],
  ];
  assert.throws(() => compileCollision([node]));
});

test("a configuration-disabled collision node never produces a hit", () => {
  const disabled = compileCollision([
    {
      name: "disabled",
      kind: "Mesh",
      behavior: 1,
      enabled: false,
      transform: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [0, 0, 0],
      ],
      positions: [
        [-1, -1, 0],
        [1, -1, 0],
        [0, 1, 0],
      ],
      indices: [0, 1, 2],
    },
  ]);
  assert.equal(traceContacts(disabled, [0, 0, 1], [0, 0, -1]).length, 0);
});
