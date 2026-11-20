import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import configuration from "../../data/protection-garage.json" with { type: "json" };

export async function decodeGarage(files, floorY) {
  const bytes = files["garage.glb"];
  if (!bytes) throw Error("车库资源不完整");
  const loaded = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  const root = loaded.scene;
  return positionGarage(root, floorY);
}

export async function positionGarage(root, floorY) {
  root.updateMatrixWorld(true);
  const [x, y, z] = configuration.anchor;
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y + 3, -z), new THREE.Vector3(0, -1, 0), 0, 12);
  const ground = ray.intersectObject(root, true)[0];
  if (!ground) throw Error("无法定位原始车库地面");
  const materials = new Map(), batches = new Map(), meshes = [], oldMaterials = new Set(), oldGeometry = new Set();
  root.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
  let slice = performance.now();
  for (const mesh of meshes) {
    const old = mesh.material;
    const key = JSON.stringify([old.color.getHex(), old.map?.uuid, old.alphaTest, old.side, old.transparent, old.opacity, old.vertexColors]);
    if (!materials.has(key)) materials.set(key, new THREE.MeshLambertMaterial({
      color: old.color, map: old.map, alphaTest: old.alphaTest, side: old.side,
      transparent: old.transparent, opacity: old.opacity, vertexColors: old.vertexColors,
    }));
    const geometries = batches.get(key) ?? [];
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      const matrix = new THREE.Matrix4();
      if (mesh.isInstancedMesh) mesh.getMatrixAt(i, matrix);
      matrix.premultiply(mesh.matrixWorld);
      const geometry = mesh.geometry.clone().applyMatrix4(matrix);
      if (matrix.determinant() < 0 && geometry.index) {
        const indices = geometry.index.array;
        for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
      }
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      if (!geometry.attributes.uv) geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
      geometries.push(geometry);
      if (performance.now() - slice > 6) { await new Promise(resolve => setTimeout(resolve, 0)); slice = performance.now(); }
    }
    batches.set(key, geometries); oldMaterials.add(old); oldGeometry.add(mesh.geometry);
  }
  const batched = new THREE.Group();
  for (const [key, geometries] of batches) {
    const geometry = mergeGeometries(geometries, false);
    if (!geometry) throw Error("车库模型合并失败");
    batched.add(new THREE.Mesh(geometry, materials.get(key)));
    for (const item of geometries) item.dispose();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  for (const material of oldMaterials) material.dispose();
  for (const geometry of oldGeometry) geometry.dispose();
  batched.position.set(-x, -ground.point.y, z);
  const group = new THREE.Group();
  group.name = "original-garage";
  group.add(batched);
  // The vehicle remains at analysis coordinates; apply the inverse display pose
  // to its surroundings. Dagor Z is reflected in glTF, hence this rotation sign.
  group.rotation.y = THREE.MathUtils.degToRad(configuration.rotationDegrees);
  group.position.y = floorY;
  return group;
}
