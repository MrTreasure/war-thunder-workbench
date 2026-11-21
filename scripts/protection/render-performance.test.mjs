import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { writeFrontalMapTexel } from "../../previews/protection-result/frontal-map.mjs";
import { cleanFrontalPaint, frontalFenderMask, frontalPaintKind } from "../../previews/protection-result/frontal-map-mask.mjs";
import { createFrontalMapDisplay } from "../../previews/protection-result/frontal-map-render.mjs";
import { createRenderScheduler } from "../../previews/protection-result/render-scheduler.mjs";
import { batchExterior, batchInterior } from "../../previews/protection-result/render-models.js";

test("multiple interaction redraws coalesce into one frame and can be cancelled", () => {
  let callback,
    calls = 0,
    scheduled = 0,
    cancelled = 0;
  const scheduler = createRenderScheduler(
    () => calls++,
    (fn) => {
      callback = fn;
      scheduled++;
      return scheduled;
    },
    () => cancelled++,
  );
  for (let i = 0; i < 100; i++) scheduler.draw();
  assert.equal(scheduled, 1);
  callback();
  assert.equal(calls, 1);
  scheduler.draw();
  assert.equal(scheduled, 2);
  scheduler.cancel();
  assert.equal(cancelled, 1);
});
test("exterior batching preserves the baked rest pose and material identity", () => {
  const root = new THREE.Group(),
    material = new THREE.MeshStandardMaterial();
  for (const x of [-2, 2]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    mesh.position.x = x;
    root.add(mesh);
  }
  const before = new THREE.Box3().setFromObject(root),
    merged = batchExterior(root),
    after = new THREE.Box3().setFromObject(merged);
  assert.equal(merged.children.length, 1);
  assert.equal(merged.children[0].material, material);
  assert.deepEqual(after.min.toArray(), before.min.toArray());
  assert.deepEqual(after.max.toArray(), before.max.toArray());
  assert.equal(merged.children[0].geometry.index.count, 72);
});
test("the frontal paint mask excludes 88A accessories but preserves the exterior model", () => {
  const mask = frontalFenderMask("cn_ztz_88a");
  assert.equal(frontalPaintKind("ex_decor_body_l_02", null, mask), 0);
  assert.equal(frontalPaintKind("ex_decor_body_r_02", null, mask), 0);
  for (const node of ["track_l", "ex_lantern_l_01", "ex_lantern_r_01", "ex_decor_01", "ex_decor_04", "ex_decor_body_r_01"]) {
    assert.equal(frontalPaintKind(node, null, mask), 0);
  }
  assert.equal(frontalPaintKind("@root", null, mask), 2);
  assert.equal(frontalPaintKind("ex_armor_body_01", null, mask), 1);
  assert.equal(frontalPaintKind("ex_decor_body_l_02", null, frontalFenderMask("ussr_t_80ud")), 1);
  const root = new THREE.Group(), material = new THREE.MeshStandardMaterial();
  for (const node of ["ex_decor_body_l_02", "ex_armor_body_01", "@root"]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const count = mesh.geometry.attributes.position.count;
    mesh.geometry.setAttribute("frontalPaint", new THREE.Uint8BufferAttribute(new Uint8Array(count).fill(frontalPaintKind(node, null, mask)), 1));
    root.add(mesh);
  }
  const [batch] = batchExterior(root).children;
  assert.equal(batch.visible, true);
  assert.equal(batch.geometry.attributes.position.count, 72);
  assert.deepEqual([...new Set(batch.geometry.attributes.frontalPaint.array)], [0, 1, 2]);
});

test("88A display cleanup only smooths tiny enclosed islands on the same lower surface", () => {
  const frame = { width: 21, height: 14, step: 0.02, minX: -3, maxX: 4, maxY: 1.07 };
  const texels = new Uint8Array(frame.width * frame.height * 4);
  const offset = (x, y) => (y * frame.width + x) * 4;
  const set = (x, y, verdict, depth = 2.9 + x * 0.001) => writeFrontalMapTexel(texels, offset(x, y), verdict, depth, frame);
  for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) set(x, y, 1);
  for (const [x, y] of [[3, 8], [4, 8], [4, 9], [3, 4], [2, 11], [6, 10], [0, 10]]) set(x, y, 2);
  set(6, 10, 2, 3.13);
  set(2, 12, 3);
  for (let y = 8; y < 12; y++) for (let x = 12; x < 17; x++) set(x, y, 2);
  const raw = texels.slice();
  const display = cleanFrontalPaint(texels, frame, frontalFenderMask("cn_ztz_88a").displayCleanup);
  assert.deepEqual(texels, raw);
  assert.deepEqual(display.filter((_, i) => i % 4), texels.filter((_, i) => i % 4));
  for (const [x, y] of [[3, 8], [4, 8], [4, 9]]) assert.equal(display[offset(x, y)], 1);
  for (const [x, y] of [[3, 4], [2, 11], [6, 10], [0, 10], [13, 10]]) assert.equal(display[offset(x, y)], 2);
  assert.equal(display[offset(2, 12)], 3);
  assert.equal(cleanFrontalPaint(texels, frame, frontalFenderMask("ussr_t_80ud")?.displayCleanup), texels);
});

test("batched original interior preserves independent component highlights", () => {
  const root = new THREE.Group();
  for (const name of ["crew", "engine"]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    mesh.userData.protectionPart = name;
    root.add(mesh);
  }
  const interior = batchInterior(root, {
    crew: { group: "crew" },
    engine: { group: "power_block" },
  });
  assert.equal(interior.partCount, 2);
  const colors = interior.mesh.geometry.attributes.color;
  const original = colors.array.slice();
  interior.select(["engine"]);
  assert.deepEqual(colors.array.slice(0, 72), original.slice(0, 72));
  assert.notDeepEqual(colors.array.slice(72), original.slice(72));
  const damaged = colors.array.slice();
  assert.equal(interior.hover("engine"), true);
  assert.equal(interior.hover("engine"), false);
  assert.notDeepEqual(colors.array, damaged);
  interior.hover(null);
  assert.deepEqual(colors.array, damaged);
  interior.select([]);
  assert.deepEqual(colors.array, original);
  interior.damage({ engine: { fraction: 0 } });
  const destroyed = colors.array.slice();
  interior.select(["engine"]);
  assert.deepEqual(colors.array, destroyed);
  interior.select([]);
  assert.deepEqual(colors.array, destroyed);
  interior.hover("engine");
  assert.notDeepEqual(colors.array, destroyed);
  interior.hover(null);
  assert.deepEqual(colors.array, destroyed);
  interior.damage({});
  assert.deepEqual(colors.array, original);
});

test("unmodeled fuel volumes remain visible and highlightable without extra draw batches", () => {
  const root = new THREE.Group();
  const crew = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  crew.userData.protectionPart = "crew";
  root.add(crew);
  const fuel = {
    name: "fuel",
    transform: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [2, 0, 0],
    ],
    positions: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ],
    indices: [0, 1, 2],
  };
  const interior = batchInterior(root, { crew: { group: "crew" }, fuel: { group: "fuel_tanks" } }, [
    fuel,
  ]);
  assert.equal(interior.partCount, 2);
  assert.equal(interior.mesh.geometry.index.count, 39);
  const before = interior.mesh.geometry.attributes.color.array.slice();
  interior.select(["fuel"]);
  assert.notDeepEqual(interior.mesh.geometry.attributes.color.array, before);
});

test("hover pointer updates only the effect layer, not the expensive vehicle scene", async () => {
  const { createAnalysisVisuals } =
    await import("../../previews/protection-result/analysis-visuals.js");
  const scene = new THREE.Scene(),
    effectScene = new THREE.Scene(),
    model = new THREE.Group();
  let main = 0,
    effects = 0;
  const visuals = createAnalysisVisuals({
    data: { collision: { nodes: [] }, parts: {} },
    model,
    frontalMapDisplay: createFrontalMapDisplay(),
    interior: {
      mesh: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()),
      select() {},
    },
    scene,
    effectScene,
    draw: () => main++,
    drawEffects: () => effects++,
  });
  visuals.aim({ point: [0, 0, 0] }, [-1, 0, 0], "penetrated");
  assert.equal(main, 0);
  assert.equal(effects, 1);
  visuals.aim(null);
  assert.equal(main, 0);
  assert.equal(effects, 2);
  visuals.setMode("armor");
  assert.equal(main, 1);
  assert.equal(model.visible, true);
  visuals.setMode("internal");
  assert.equal(model.visible, false);
  visuals.setMode("exterior");
  assert.equal(model.visible, true);
  visuals.disposeMap();
});
