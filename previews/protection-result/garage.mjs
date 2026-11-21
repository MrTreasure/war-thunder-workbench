import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import premiumGarage from "../../data/protection-garage.json" with { type: "json" };
import regularGarage from "../../data/protection-garage-regular.json" with { type: "json" };
const positions = { [regularGarage.place]: regularGarage, [premiumGarage.place]: premiumGarage };
import { mirrorZ, transformPoint } from "./geometry.mjs";

export function garagePlacement(nodes) {
  const tracks = nodes.filter(node => node.enabled !== false && /^track_[lr](?:_\d+)?_dm$/.test(node.name));
  const wheels = nodes.filter(node => node.enabled !== false && /^(?:wheel|tire|tyre)_[a-z0-9_]+_dm$/.test(node.name) && !/spare|decor/.test(node.name));
  const supports = tracks.length >= 2 ? tracks : wheels;
  if (supports.length < 2) throw Error("缺少履带或车轮支撑坐标");
  const points = [];
  let floorY = Infinity;
  for (const track of supports) {
    const box = new THREE.Box3().setFromPoints(track.positions.map(p => new THREE.Vector3(...mirrorZ(transformPoint(p, track.transform)))));
    floorY = Math.min(floorY, box.min.y);
    for (const t of supports === tracks ? [0.2, 0.5, 0.8] : [0.5]) points.push([THREE.MathUtils.lerp(box.min.x, box.max.x, t), 0, (box.min.z + box.max.z) / 2]);
  }
  return { floorY: floorY - 0.015, points };
}

export function createGarageLoader() {
  const loader = new GLTFLoader();
  loader.register(parser => ({
    name: "garage_image_loading",
    beforeRoot() {
      // ImageBitmapLoader fetches blob URLs (connect-src); TextureLoader uses
      // the already permitted img-src blob path, like the vehicle's textures.
      parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    },
  }));
  return loader;
}

export async function verifyGarageTextures(loaded) {
  const materials = await loaded.parser.getDependencies("material");
  for (const [index, source] of loaded.parser.json.materials.entries()) {
    if (source.pbrMetallicRoughness?.baseColorTexture && !materials[index]?.map?.image)
      throw Error("车库贴图加载失败，已停止显示白模");
  }
}

export async function decodeGarage(files, floorY, supportPoints, place) {
  const bytes = files["garage.glb"];
  if (!bytes) throw Error("车库资源不完整");
  const loaded = await createGarageLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  await verifyGarageTextures(loaded);
  const root = loaded.scene;
  return positionGarage(root, floorY, supportPoints, place);
}

export async function positionGarage(root, floorY, supportPoints = [[0, 0, 0]], place = premiumGarage.place) {
  const configuration = positions[place];
  root.updateMatrixWorld(true);
  const [x, y, z] = configuration.anchor;
  const supports = supportPoints.map(point => {
    const source = new THREE.Vector3(...point).applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(configuration.rotationDegrees));
    source.add(new THREE.Vector3(x, y + 3, -z));
    const ray = new THREE.Raycaster(source, new THREE.Vector3(0, -1, 0), 0, 12);
    return ray.intersectObject(root, true)[0];
  });
  if (!supports.length || supports.some(hit => !hit)) throw Error("无法定位原始车库地面");
  const groundY = Math.max(...supports.map(hit => hit.point.y));
  const materials = new Map(), batches = new Map(), meshes = [], oldMaterials = new Set(), oldGeometry = new Set();
  root.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
  let slice = performance.now();
  for (const mesh of meshes) {
    const old = mesh.material;
    const key = JSON.stringify([old.color.getHex(), old.map?.uuid, old.alphaTest, old.side, old.transparent, old.opacity, old.vertexColors,
      old.roughness, old.metalness, old.normalMap?.uuid, old.roughnessMap?.uuid, old.metalnessMap?.uuid, old.emissive?.getHex()]);
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({
      color: old.color, map: old.map, alphaTest: old.alphaTest, side: old.side,
      transparent: old.transparent, opacity: old.opacity, vertexColors: old.vertexColors,
      roughness: old.roughness ?? 0.85, metalness: old.metalness ?? 0,
      normalMap: old.normalMap, roughnessMap: old.roughnessMap, metalnessMap: old.metalnessMap,
      emissive: old.emissive, emissiveMap: old.emissiveMap,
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
    const mesh = new THREE.Mesh(geometry, materials.get(key));
    mesh.receiveShadow = true;
    batched.add(mesh);
    for (const item of geometries) item.dispose();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  for (const material of oldMaterials) material.dispose();
  for (const geometry of oldGeometry) geometry.dispose();
  batched.position.set(-x, -groundY, z);
  const group = new THREE.Group();
  group.name = "original-garage";
  group.add(batched);
  // The vehicle remains at analysis coordinates; apply the inverse display pose
  // to its surroundings. Dagor Z is reflected in glTF, hence this rotation sign.
  group.rotation.y = THREE.MathUtils.degToRad(configuration.rotationDegrees);
  group.position.y = floorY;
  group.userData.supportHeights = supports.map(hit => hit.point.y - groundY + floorY);
  return group;
}
