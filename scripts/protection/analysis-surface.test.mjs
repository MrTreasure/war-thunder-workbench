import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createAnalysisSurface } from "../../previews/protection-result/analysis-surface.mjs";
import { createFrontalMapDisplay } from "../../previews/protection-result/frontal-map-render.mjs";
import { createAnalysisVisuals } from "../../previews/protection-result/analysis-visuals.js";

const node = (name, transform = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [2, 3, 4]], extra = {}) => ({
  name, enabled: true, behavior: 1, kind: "Mesh", transform,
  positions: [[0, 0, 1], [1, 0, 1], [0, 1, 1]], indices: [0, 1, 2], ...extra,
});

test("one batch preserves exact transformed native triangles, mirrors once and excludes inactive/internal/auxiliary nodes", () => {
  const nodes = [node("armor"), node("reflected", [[-1, 0, 0], [0, 2, 0], [0, 0, 1], [-2, 0, 3]]),
    node("unknown_dm"), node("crew"), node("disabled", undefined, { enabled: false }), node("aux", undefined, { behavior: 2 })];
  const parts = { armor: { internal: false }, reflected: { internal: false }, crew: { internal: true }, disabled: {}, aux: {} };
  const original = structuredClone({ nodes, parts }), display = createFrontalMapDisplay();
  const surface = createAnalysisSurface(nodes, parts, display), { geometry, material } = surface.mesh;
  assert.equal(surface.group.children.length, 1);
  assert.equal(surface.group.visible, false);
  assert.equal(geometry.attributes.position.count, 9);
  assert.equal(geometry.index, null);
  assert.deepEqual([...geometry.attributes.position.array.slice(0, 9)], [2, 3, -5, 2, 4, -5, 3, 3, -5]);
  assert.deepEqual([...geometry.attributes.position.array.slice(9, 18)], [-2, 0, -4, -3, 0, -4, -2, 2, -4]);
  for (let i = 0; i < 9; i++) assert.equal(geometry.attributes.normal.getZ(i), -1);
  assert.deepEqual([...geometry.attributes.frontalPaint.array], [1, 1, 1, 1, 1, 1, 0, 0, 0]);
  assert.equal(material.isMeshLambertMaterial, true);
  assert.equal(material.side, THREE.FrontSide);
  assert.equal(material.map, null);
  assert.equal(material.depthTest, true);
  assert.equal(material.transparent, false);
  assert.deepEqual({ nodes, parts }, original);
  surface.dispose(); display.dispose();
});

test("collision surface reuses the existing shader and uniform objects; track masks and unknown cells stay neutral", () => {
  const display = createFrontalMapDisplay();
  const surface = createAnalysisSurface([node("armor"), node("track_l"), node("unknown_dm")], { armor: {}, track_l: {} }, display);
  assert.deepEqual([...surface.mesh.geometry.attributes.frontalPaint.array], [1, 1, 1, 0, 0, 0, 0, 0, 0]);
  const exterior = new THREE.MeshStandardMaterial();
  display.patchMaterial(exterior);
  const shader = () => ({ uniforms: {}, vertexShader: "#include <begin_vertex>", fragmentShader: "#include <colorspace_fragment>" });
  const collisionShader = shader(), exteriorShader = shader();
  surface.mesh.material.onBeforeCompile(collisionShader);
  exterior.onBeforeCompile(exteriorShader);
  for (const [name, uniform] of Object.entries(exteriorShader.uniforms)) assert.equal(collisionShader.uniforms[name], uniform);
  display.setVisible(true);
  assert.equal(collisionShader.uniforms.frontalMapEnabled.value, true);
  const texels = new Uint8Array([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255]);
  display.update(texels, { width: 3, height: 1, step: 0.1, minZ: 0, maxY: 1, minX: 0, maxX: 2 });
  assert.equal(collisionShader.uniforms.frontalMapTexture.value.image.data, texels);
  assert(collisionShader.fragmentShader.includes("if (center.r < 1.0 || center.r > 2.0) return lit;"));
  assert(collisionShader.vertexShader.includes("vFrontalPaint = frontalPaint;"));
  surface.dispose(); exterior.dispose(); display.dispose();
});

test("exterior distribution swaps the HD parent once; mode switches restore the expected surface and disposal owns only the shell", () => {
  const display = createFrontalMapDisplay(), surface = createAnalysisSurface([node("armor")], { armor: {} }, display);
  const scene = new THREE.Scene(), effectScene = new THREE.Scene(), model = new THREE.Group();
  const activeModel = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  model.add(activeModel);
  scene.add(model);
  let geometries = 0, materials = 0, hdDisposals = 0;
  surface.mesh.geometry.addEventListener("dispose", () => geometries++);
  surface.mesh.material.addEventListener("dispose", () => materials++);
  activeModel.geometry.addEventListener("dispose", () => hdDisposals++);
  const visuals = createAnalysisVisuals({ data: { collision: { nodes: [] }, parts: {} }, model,
    frontalMapDisplay: display, distributionSurface: surface,
    interior: { mesh: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), select() {} },
    scene, effectScene, draw() {}, drawEffects() {},
  });
  assert.equal(surface.group.parent, scene);
  assert.equal(surface.group.visible, false);
  visuals.setMapVisible(true);
  assert.equal(surface.group.visible, true);
  assert.equal(model.visible, false);
  activeModel.visible = true; // Viewer drag/motion updates cannot unhide the HD parent.
  assert.equal(model.visible, false);
  for (let i = 0; i < 5; i++) visuals.setMapVisible(true);
  assert.equal(scene.children.filter((child) => child === surface.group).length, 1);
  visuals.setMode("armor");
  assert.equal(surface.group.visible, false);
  assert.equal(model.visible, true);
  visuals.setMode("internal");
  assert.equal(surface.group.visible, false);
  assert.equal(model.visible, false);
  visuals.setMode("exterior");
  assert.equal(surface.group.visible, true);
  assert.equal(model.visible, false);
  visuals.setMapVisible(false);
  visuals.setMode("exterior");
  assert.equal(model.visible, true);
  assert.equal(surface.group.visible, false);
  visuals.setMapVisible(true);
  visuals.dispose(); visuals.dispose(); surface.dispose();
  assert.equal(geometries, 1);
  assert.equal(materials, 1);
  assert.equal(hdDisposals, 0);
  assert.equal(surface.group.parent, null);
  assert.equal(scene.children.includes(model), true);
});

test("omitting the optional surface preserves the existing HD overlay fallback", () => {
  const scene = new THREE.Scene(), model = new THREE.Group(), display = createFrontalMapDisplay();
  const visuals = createAnalysisVisuals({ data: { collision: { nodes: [] }, parts: {} }, model,
    frontalMapDisplay: display, interior: { mesh: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), select() {} },
    scene, effectScene: new THREE.Scene(), draw() {}, drawEffects() {},
  });
  visuals.setMapVisible(true);
  assert.equal(model.visible, true);
  visuals.setMode("internal");
  assert.equal(model.visible, false);
  visuals.setMode("exterior");
  assert.equal(model.visible, true);
  visuals.setMapVisible(false);
  assert.equal(model.visible, true);
  visuals.dispose();
});
