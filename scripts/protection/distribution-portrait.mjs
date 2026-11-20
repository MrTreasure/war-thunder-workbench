import * as THREE from "three";
import { nativeExterior } from "../../previews/protection-result/native-models.js";

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setClearColor(0x242e32);
const [width, height] = [768, 576];
renderer.setSize(width, height, false);
const scene = new THREE.Scene();
const key = new THREE.DirectionalLight(0xffedcc, 1.8);
key.position.set(7, 9, 6);
scene.add(new THREE.HemisphereLight(0xcbd9e4, 0x6b6a56, 1.8), key);

async function exterior(target, resources) {
  const wasm = await fetch("/decoder.wasm").then(checked).then(response => response.arrayBuffer());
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
      worker.postMessage({ type: "load", target, resources, detail: true, wasm, exteriorOnly: true }, [wasm]);
    });
  } finally { worker.terminate(); }
}
function checked(response) {
  if (!response.ok) throw Error(`${response.status} ${new URL(response.url).pathname}`);
  return response;
}

// Match the sampler's orthographic projection. The exterior decoder mirrors Z.
window.renderDistribution = async (target, resources, sampling, mask) => {
  const decoded = await exterior(target, resources);
  if (!decoded.materials.some(material => material.color)) throw Error("Vehicle does not have decoded textures");
  const model = nativeExterior(decoded, { software: true, anisotropy: 4 });
  const { bounds, scaleMetresPerSample: scale, rayStartXMetres } = sampling;
  const halfW = sampling.width * scale / 2, halfH = sampling.height * scale / 2;
  const y = (bounds[1][0] + bounds[1][1]) / 2, z = -(bounds[2][0] + bounds[2][1]) / 2;
  const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, .1, 100);
  camera.position.set(rayStartXMetres, y, z);
  camera.lookAt(rayStartXMetres - 1, y, z);
  const texture = new THREE.DataTexture(new Uint8Array(mask), sampling.width, sampling.height, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const materials = new Set(), textures = new Set();
  model.traverse(mesh => {
    if (mesh.isMesh) materials.add(mesh.material);
  });
  if (!materials.size) throw Error("Vehicle does not have exterior meshes");
  for (const material of materials) {
    if (material.map) textures.add(material.map);
    material.onBeforeCompile = shader => {
      shader.uniforms.weakPatch = { value: texture };
      shader.uniforms.patchTint = { value: new THREE.Color(0x68db3e) };
      shader.fragmentShader = `uniform sampler2D weakPatch; uniform vec3 patchTint;\n${shader.fragmentShader}`
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec2 patchUv = vec2(gl_FragCoord.x / ${width}.0, 1.0 - gl_FragCoord.y / ${height}.0);
          float patchStrength = texture2D(weakPatch, patchUv).r;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.58 + patchTint * 0.42, patchStrength * 0.86);`);
    };
  }
  scene.add(model);
  try {
    renderer.render(scene, camera);
    return { image: renderer.domElement.toDataURL("image/webp", 0.91).split(",")[1], box: new THREE.Box3().setFromObject(model), triangles: renderer.info.render.triangles };
  } finally {
    scene.remove(model);
    model.traverse(mesh => mesh.geometry?.dispose());
    for (const item of [...materials, ...textures, texture]) item.dispose();
  }
};
