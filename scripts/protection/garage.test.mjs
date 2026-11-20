import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { positionGarage, verifyGarageTextures } from "../../previews/protection-result/garage.mjs";
import configuration from "../../data/protection-garage.json" with { type: "json" };

test("garage batching preserves instanced geometry, reflected winding and display-floor alignment", async () => {
  const root = new THREE.Group(), [x, y, z] = configuration.anchor;
  const material = new THREE.MeshStandardMaterial();
  const texture = new THREE.Texture({ width: 1, height: 1 });
  material.map = texture;
  material.roughness = 0.67; material.metalness = 0.2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), material);
  floor.rotation.x = -Math.PI / 2; floor.position.set(x, y, -z); root.add(floor);
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 2);
  boxes.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(x + 10, y + 0.5, -z), new THREE.Quaternion(), new THREE.Vector3(-1, 1, 1)));
  boxes.setMatrixAt(1, new THREE.Matrix4().makeTranslation(x - 10, y + 0.5, -z));
  root.add(boxes);
  const garage = await positionGarage(root, -0.04);
  assert.equal(garage.children[0].children.length, 1);
  assert.equal(garage.children[0].children[0].material.map, texture);
  assert.equal(garage.children[0].children[0].material.isMeshStandardMaterial, true);
  assert.equal(garage.children[0].children[0].material.roughness, 0.67);
  assert.equal(garage.children[0].children[0].material.metalness, 0.2);
  assert.equal(garage.children[0].children[0].geometry.index.count / 3, 26);
  garage.updateMatrixWorld(true);
  const hits = new THREE.Raycaster(new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, -1, 0)).intersectObject(garage, true);
  assert(Math.abs(hits[0].point.y + 0.04) < 1e-4);
  assert.equal(garage.rotation.y, THREE.MathUtils.degToRad(configuration.rotationDegrees));
  garage.traverse(mesh => { if (mesh.isMesh) { mesh.geometry.dispose(); mesh.material.dispose(); } });
  texture.dispose();
});
test("missing original ground fails explicitly instead of guessing a placement", async () => {
  await assert.rejects(positionGarage(new THREE.Group(), 0), /无法定位/);
});
test("support probes align with the upper floor instead of the inspection pit bottom", async () => {
  const root = new THREE.Group(), [x, y, z] = configuration.anchor;
  const material = new THREE.MeshStandardMaterial();
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), material);
  pit.rotation.x = -Math.PI / 2; pit.position.set(x, y - 2, -z); root.add(pit);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  const local = new THREE.Vector3(2, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(configuration.rotationDegrees));
  floor.rotation.x = -Math.PI / 2; floor.position.set(x + local.x, y, -z + local.z); root.add(floor);
  const group = await positionGarage(root, 0, [[0, 0, 0], [2, 0, 1]]);
  assert(Math.abs(group.userData.supportHeights[0] + 2) < 1e-4);
  assert(Math.abs(group.userData.supportHeights[1]) < 1e-4);
});
test("silent loader texture failures are rejected before an untextured garage is displayed", async () => {
  const parser = { json: { materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] },
    getDependencies: async () => [new THREE.MeshStandardMaterial()] };
  await assert.rejects(verifyGarageTextures({ parser }), /贴图加载失败/);
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture({ width: 1, height: 1 }) });
  parser.getDependencies = async () => [material];
  await verifyGarageTextures({ parser });
  material.map.dispose(); material.dispose();
});
