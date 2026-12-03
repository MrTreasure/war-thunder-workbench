import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { configureLighting } from "../../previews/protection-result/render-quality.mjs";
import { decodeGarage, garagePlacement } from "../../previews/protection-result/garage.mjs";
import { nativeExterior } from "../../previews/protection-result/native-models.js";
import { createFrontalMapDisplay } from "../../previews/protection-result/frontal-map-render.mjs";

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setSize(1536, 1152, false);
renderer.setPixelRatio(1);
renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
  throw Error(`Capture shader: ${gl.getProgramInfoLog(program)} ${gl.getShaderInfoLog(vertex)} ${gl.getShaderInfoLog(fragment)}`);
};
const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
const environment = pmrem.fromScene(room, .04);
room.dispose(); pmrem.dispose();
function checked(response) {
  if (!response.ok) throw Error(`${response.status} ${new URL(response.url).pathname}`);
  return response;
}
async function exterior(target, resources) {
  const wasm = await fetch("/decoder.wasm").then(checked).then(r => r.arrayBuffer());
  const worker = new Worker(new URL("../../previews/protection-result/native-worker.js", import.meta.url), { type: "module" });
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = event => reject(Error(event.message));
      worker.onmessage = async ({ data }) => {
        if (data.type === "resource") {
          try {
            const bytes = await fetch(`/resource/${data.key}`).then(checked).then(r => r.arrayBuffer());
            worker.postMessage({ type: "resource", id: data.id, bytes }, [bytes]);
          } catch (error) { reject(error); }
        } else if (data.type === "error") reject(Error(data.message));
        else if (data.type === "complete") resolve(data.result);
      };
      worker.postMessage({ type: "load", target, resources, detail: true, wasm, exteriorOnly: true, separateMaterialLayers: true }, [wasm]);
    });
  } finally { worker.terminate(); }
}
function cameraFor(model, bounds, view) {
  const focus = new THREE.Vector3((bounds[0][0] + bounds[0][1]) / 2,
    (bounds[1][0] + bounds[1][1]) / 2, -(bounds[2][0] + bounds[2][1]) / 2);
  const heading = THREE.MathUtils.degToRad(view === "front" ? 0 : 32);
  const elevation = THREE.MathUtils.degToRad(view === "front" ? 5 : 12);
  const forward = new THREE.Vector3(Math.cos(heading) * Math.cos(elevation), Math.sin(elevation), Math.sin(heading) * Math.cos(elevation));
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), forward).normalize();
  const up = new THREE.Vector3().crossVectors(forward, right).normalize();
  const camera = new THREE.PerspectiveCamera(33, 4 / 3, .1, 160);
  const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), horizontal = vertical * camera.aspect;
  let distance = 4;
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.attributes.position, point = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).sub(focus);
      distance = Math.max(distance, point.dot(forward) + Math.max(Math.abs(point.dot(right)) / (horizontal * .88), Math.abs(point.dot(up)) / (vertical * .86)));
    }
  });
  camera.position.copy(focus).addScaledVector(forward, distance);
  camera.lookAt(focus); camera.updateMatrixWorld(true);
  return camera;
}
function disposeTree(root) {
  const materials = new Set(), textures = new Set();
  root.traverse(mesh => {
    mesh.geometry?.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}
// The browser still uses the live viewer's surface/part/depth shader. A second
// camera observes the SAME sampled frontal field; it never changes ballistics.
window.renderDistribution = async (target, resources, field) => {
  const scene = new THREE.Scene();
  const lights = configureLighting(renderer, scene, true, target.id);
  lights.ambient.intensity = 1.5; lights.ambient.groundColor.setHex(0x8b8171);
  lights.fill.position.set(7, 1.4, -5); lights.fill.intensity = 1.4;
  renderer.toneMappingExposure = 1.12;
  scene.environment = environment.texture; scene.environmentIntensity = .7;
  scene.background = new THREE.Color(0xa1b4bc); scene.fog = new THREE.Fog(0xa1b4bc, 30, 75);
  const display = createFrontalMapDisplay(target.id, { exterior: true });
  const decoded = await exterior(target, resources);
  if (!decoded.materials.some(material => material.color)) throw Error("Vehicle has no verified native textures");
  const model = nativeExterior({ ...decoded, data: target.data }, { software: false, anisotropy: 4, frontalMapDisplay: display });
  scene.add(model);
  let backdrop;
  try {
    const placement = garagePlacement(target.data.collision.nodes);
    const box = new THREE.Box3().setFromObject(model);
    const centerX = placement.points.reduce((sum, point) => sum + point[0], 0) / placement.points.length;
    const bounds = [[centerX, centerX], [box.min.y, box.max.y], [-box.max.z, -box.min.z]];
    const bytes = new Uint8Array(await fetch("/portrait-garage.glb").then(checked).then(r => r.arrayBuffer()));
    backdrop = await decodeGarage({ "garage.glb": bytes }, placement.floorY, placement.points, "tank");
    scene.add(backdrop);
    if (field.frame) {
      // JSON cannot carry NaN: the runner sends the IEEE float bytes explicitly.
      const margins = new Float32Array(new Uint8Array(field.marginBytes).buffer);
      display.update(new Uint8Array(field.texels), field.frame, new Uint8Array(field.surfaceTexels), margins);
      display.setBlockedVisible(true); display.setVisible(true);
    }
    const views = [];
    for (const view of ["front", "oblique"]) {
      renderer.render(scene, cameraFor(model, bounds, view));
      views.push({ view, image: renderer.domElement.toDataURL("image/webp", .91).split(",")[1], width: 1536, height: 1152 });
    }
    return { views, triangles: renderer.info.render.triangles,
      detailAudit: { lighting: "daylight-garage", materialLayers: "native-separated", tint: "shared-frontal-surface-part-depth", blockedVisible: true, projection: "fixed-frontal" } };
  } finally {
    if (backdrop) disposeTree(backdrop);
    disposeTree(model); display.dispose(); scene.clear();
  }
};
