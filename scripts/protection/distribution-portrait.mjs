import * as THREE from "three";
import { nativeExterior } from "../../previews/protection-result/native-models.js";

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setClearColor(0x242e32);
const defaultSize = [768, 576];
renderer.setSize(...defaultSize, false);
const scene = new THREE.Scene();
const key = new THREE.DirectionalLight(0xffedcc, 1.8);
key.position.set(7, 9, 6);
scene.add(new THREE.HemisphereLight(0xcbd9e4, 0x6b6a56, 1.8), key);

async function exterior(target, resources, precise88A) {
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
      worker.postMessage({ type: "load", target, resources, detail: true, wasm, exteriorOnly: true, portraitMaterialLayers: precise88A }, [wasm]);
    });
  } finally { worker.terminate(); }
}
function checked(response) {
  if (!response.ok) throw Error(`${response.status} ${new URL(response.url).pathname}`);
  return response;
}

function makeLayer(image, color) {
  if (!image) return null;
  const map = new THREE.DataTexture(image.binary, image.metadata.width, image.metadata.height);
  map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function addLayers(shader, camo, ao, opaque) {
  if (!camo && !ao) return;
  shader.vertexShader = `attribute vec2 portraitUv1;
    attribute float portraitHasUv1;
    varying vec2 vPortraitUv;
    varying float vPortraitHasUv;
    ${shader.vertexShader}`.replace("#include <uv_vertex>", `#include <uv_vertex>
      vPortraitUv = portraitUv1;
      vPortraitHasUv = portraitHasUv1;`);
  shader.uniforms.portraitCamo = { value: camo };
  shader.uniforms.portraitAO = { value: ao };
  shader.fragmentShader = `uniform sampler2D portraitCamo;
    uniform sampler2D portraitAO;
    varying vec2 vPortraitUv;
    varying float vPortraitHasUv;
    ${shader.fragmentShader}`.replace("#include <map_fragment>", `#include <map_fragment>
      if (vPortraitHasUv > .5) {
        ${camo ? "diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(portraitCamo, vPortraitUv).rgb, diffuseColor.a);" : ""}
        ${ao ? "diffuseColor.rgb *= texture2D(portraitAO, vPortraitUv).r;" : ""}
      }
      ${opaque ? "diffuseColor.a = 1.0;" : ""}`);
}

function portraitPixels(width, height) {
  const gl = renderer.getContext(), rgba = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  return rgba;
}

function auditLower(neutral, painted, lower, sampling, mask, width, height) {
  let considered = 0, visiblyGreen = 0, offMaskChanged = 0;
  for (let y = lower.top; y < lower.bottom; y++) for (let x = lower.left; x < lower.right; x++) {
    const opacity = mask[y * sampling.width + x];
    const px = Math.floor((x + .5) * width / sampling.width);
    const py = height - 1 - Math.floor((y + .5) * height / sampling.height);
    const i = 4 * (py * width + px);
    const score = (rgb) => rgb[i + 1] - Math.max(rgb[i], rgb[i + 2]);
    if (opacity >= 128) {
      considered++;
      if (score(painted) - score(neutral) >= 12) visiblyGreen++;
    } else if (!opacity && Math.abs(score(painted) - score(neutral)) > 1) offMaskChanged++;
  }
  if (considered < 80 || visiblyGreen < considered * .85 || offMaskChanged) {
    throw Error(`88A lower hull tint audit failed: ${visiblyGreen}/${considered}, off mask ${offMaskChanged}`);
  }
  return { considered, visiblyGreen, offMaskChanged };
}

// Match the sampler's orthographic projection. The exterior decoder mirrors Z.
window.renderDistribution = async (target, resources, sampling, mask, { precise88A, lower }) => {
  const [width, height] = sampling.nativeGrid ? [sampling.width, sampling.height] : defaultSize;
  renderer.setSize(width, height, false);
  const decoded = await exterior(target, resources, precise88A);
  if (!decoded.materials.some(material => material.color)) throw Error("Vehicle does not have decoded textures");
  const detailAudit = precise88A ? {} : null;
  if (detailAudit) {
    const hull = decoded.materials.find(item => item.name === "matR0_dynamic_masked_tank");
    const names = ["color", "normal", "camoLayer", "occlusionLayer"];
    if (!hull || names.some(name => !hull[name]) || hull.color.metadata.width !== 2048 || hull.normal.metadata.width !== 2048) throw Error("88A is missing its native HD hull layers");
    detailAudit.hullLayers = Object.fromEntries(names.map(name => [name, [hull[name].metadata.width, hull[name].metadata.height]]));
  }
  const model = nativeExterior(decoded, { software: !precise88A, anisotropy: 4, portraitMaterialLayers: precise88A });
  const { bounds, scaleMetresPerSample: scale, rayStartXMetres } = sampling;
  const halfW = sampling.width * scale / 2, halfH = sampling.height * scale / 2;
  const y = (bounds[1][0] + bounds[1][1]) / 2, z = -(bounds[2][0] + bounds[2][1]) / 2;
  const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, .1, 100);
  camera.position.set(rayStartXMetres, y, z);
  camera.lookAt(rayStartXMetres - 1, y, z);
  const texture = new THREE.DataTexture(new Uint8Array(mask), sampling.width, sampling.height, THREE.RedFormat);
  texture.magFilter = precise88A || sampling.nativeGrid ? THREE.NearestFilter : THREE.LinearFilter;
  texture.needsUpdate = true;
  const materials = new Set(), textures = new Set();
  const layers = new Map(decoded.materials.map(material => [material.name, material]));
  const strengths = { value: lower ? 0 : 1 };
  const fill = precise88A ? new THREE.DirectionalLight(0xe3ecfa, .8) : null;
  if (fill) fill.position.set(6, 1, -3);
  model.traverse(mesh => {
    if (mesh.isMesh) materials.add(mesh.material);
  });
  if (!materials.size) throw Error("Vehicle does not have exterior meshes");
  for (const material of materials) {
    for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) if (map) textures.add(map);
    const source = layers.get(material.name);
    const camo = makeLayer(source.camoLayer, true), ao = makeLayer(source.occlusionLayer, false);
    if (camo) textures.add(camo);
    if (ao) textures.add(ao);
    material.customProgramCacheKey = () => `${precise88A}:${Boolean(camo)}:${Boolean(ao)}:${source.cutoff}:${source.blend}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.weakPatch = { value: texture };
      shader.uniforms.patchTint = { value: new THREE.Color(precise88A ? 0x71ee3b : 0x68db3e) };
      shader.uniforms.patchOpacity = strengths;
      addLayers(shader, camo, ao, source.cutoff === null && !source.blend);
      const patch = `vec2 patchUv = vec2(gl_FragCoord.x / ${width}.0, 1.0 - gl_FragCoord.y / ${height}.0);
        float patchStrength = texture2D(weakPatch, patchUv).r * patchOpacity;`;
      shader.fragmentShader = `uniform sampler2D weakPatch;
        uniform vec3 patchTint;
        uniform float patchOpacity;
        ${shader.fragmentShader}`;
      if (precise88A) {
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `${patch}
          outgoingLight = mix(outgoingLight, outgoingLight * .5 + patchTint * .55, patchStrength * .93);
          #include <opaque_fragment>`);
      } else {
        shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
          ${patch}
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.58 + patchTint * 0.42, patchStrength * 0.86);`);
      }
    };
  }
  scene.add(model);
  if (fill) scene.add(fill);
  try {
    renderer.render(scene, camera);
    if (lower) {
      const neutral = portraitPixels(width, height);
      strengths.value = 1;
      for (const material of materials) material.needsUpdate = true;
      renderer.render(scene, camera);
      detailAudit.lowerHull = auditLower(neutral, portraitPixels(width, height), lower, sampling, mask, width, height);
    }
    return { image: renderer.domElement.toDataURL(precise88A ? "image/png" : "image/webp", 0.91).split(",")[1], box: new THREE.Box3().setFromObject(model), triangles: renderer.info.render.triangles, detailAudit };
  } finally {
    scene.remove(model);
    if (fill) scene.remove(fill);
    model.traverse(mesh => mesh.geometry?.dispose());
    for (const item of [...materials, ...textures, texture]) item.dispose();
  }
};
