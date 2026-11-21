import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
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
test("distribution hides both track meshes before colors load, leaving shared-material armor alone", async () => {
  const { createAnalysisVisuals } = await import("../../previews/protection-result/analysis-visuals.js");
  const model = new THREE.Group(), mat = new THREE.MeshStandardMaterial();
  for (const _lod of [0, 1]) {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    const track = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    track.userData.frontalTrack = true;
    root.add(track);
    model.add(batchExterior(root));
  }
  const meshes = model.children.flatMap(lod => lod.children);
  const tracks = meshes.filter(mesh => mesh.userData.frontalTrack);
  const rest = meshes.filter(mesh => !mesh.userData.frontalTrack);
  assert.equal(tracks.length, 2);
  assert.equal(rest.length, 2);
  const frontalMapDisplay = createFrontalMapDisplay();
  let shadowChanges = 0;
  const visuals = createAnalysisVisuals({ data: { collision: { nodes: [] }, parts: {} },
    model, frontalMapDisplay, scene: new THREE.Scene(), effectScene: new THREE.Scene(),
    interior: { mesh: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()) },
    draw() {}, drawEffects() {}, onMapGeometryChange: () => shadowChanges++ });
  visuals.setMapView(true);
  assert(tracks.every(mesh => !mesh.visible));
  assert(rest.every(mesh => mesh.visible));
  visuals.setMapVisible(false);
  assert(tracks.every(mesh => !mesh.visible), "recalculating does not flash the tracks back on");
  visuals.setMode("armor");
  assert(tracks.every(mesh => mesh.visible));
  visuals.setMode("exterior");
  assert(tracks.every(mesh => !mesh.visible));
  visuals.setMapView(false);
  assert(tracks.every(mesh => mesh.visible));
  assert.equal(shadowChanges, 4);
  visuals.disposeMap();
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
