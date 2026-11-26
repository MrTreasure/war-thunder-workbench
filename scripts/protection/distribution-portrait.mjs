import * as THREE from "three";
import { configureLighting } from "../../previews/protection-result/render-quality.mjs";
import { decodeGarage } from "../../previews/protection-result/garage.mjs";
import { nativeExterior } from "../../previews/protection-result/native-models.js";

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setClearColor(0x242e32);
const defaultSize = [1536, 1152];
renderer.setSize(...defaultSize, false);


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

function auditLower(neutral, painted, lower, sampling, mask, width, height, linear) {
  let considered = 0, visiblyGreen = 0, offMaskChanged = 0;
  for (let y = lower.top; y < lower.bottom; y++) for (let x = lower.left; x < lower.right; x++) {
    const index = y * sampling.width + x;
    const opacity = mask[index];
    const px = Math.floor((x + .5) * width / sampling.width);
    const py = height - 1 - Math.floor((y + .5) * height / sampling.height);
    const i = 4 * (py * width + px);
    const score = (rgb) => rgb[i + 1] - Math.max(rgb[i], rgb[i + 2]);
    if (opacity >= 128) {
      considered++;
      if (score(painted) - score(neutral) >= 12) visiblyGreen++;
    } else if (!opacity && Math.abs(score(painted) - score(neutral)) > 1) {
      // At 6:1 scaling the nearest pixel center is slightly off the sample
      // center, so linear filtering can affect its immediate neighbors.
      const stride = sampling.width;
      const nearColor = linear && [-stride, 0, stride].some(row =>
        [-1, 0, 1].some(col => mask[index + row + col]));
      if (!nearColor) offMaskChanged++;
    }
  }
  if (considered < 80 || visiblyGreen < considered * .85 || offMaskChanged) {
    throw Error(`Lower hull tint audit failed: ${visiblyGreen}/${considered}, off mask ${offMaskChanged}`);
  }
  return { considered, visiblyGreen, offMaskChanged };
}

// Review the mask with the sampler's orthographic pose, then compose the
// daylight screenshot with a separate camera. Neither changes the ray grid.
window.renderDistribution = async (target, resources, sampling, mask, { precise88A, lower, lighting }) => {
  const scene = new THREE.Scene();
  const lights = configureLighting(renderer, scene, true, target.id);
  const daylight = lighting === "daylight";
  renderer.setClearColor(daylight ? 0x505d63 : 0x242e32);
  if (daylight) {
    lights.ambient.intensity = 1.5;
    lights.ambient.groundColor.setHex(0x8b8171);
    lights.fill.position.set(7, 1.4, -5);
    lights.fill.intensity = 1.4;
    renderer.toneMappingExposure = 1.12;
  }
  const [width, height] = sampling?.nativeGrid ? [sampling.width, sampling.height] : defaultSize;
  renderer.setSize(width, height, false);
  const decoded = await exterior(target, resources, precise88A);
  if (!decoded.materials.some(material => material.color)) throw Error("Vehicle does not have decoded textures");
  const detailAudit = precise88A || lower ? {} : null;
  if (precise88A) {
    const hull = decoded.materials.find(item => item.name === "matR0_dynamic_masked_tank");
    const names = ["color", "normal", "camoLayer", "occlusionLayer"];
    if (!hull || names.some(name => !hull[name]) || hull.color.metadata.width !== 2048 || hull.normal.metadata.width !== 2048) throw Error("88A is missing its native HD hull layers");
    detailAudit.hullLayers = Object.fromEntries(names.map(name => [name, [hull[name].metadata.width, hull[name].metadata.height]]));
  }
  const model = nativeExterior(daylight ? { ...decoded, data: target.data } : decoded, { software: true, anisotropy: 4, portraitMaterialLayers: precise88A,
    frontalMapDisplay: daylight ? { fenderMask: null, patchMaterial() {} } : undefined });
  if (!sampling) {
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
    const scale = Math.max(size.z / (width * .85), size.y / (height * .8));
    sampling = { width, height, bounds: [[box.min.x, box.max.x], [box.min.y, box.max.y], [-box.max.z, -box.min.z]], scaleMetresPerSample: scale, rayStartXMetres: box.max.x + 10 };
    mask = new Uint8Array(width * height);
  }
  const { bounds, scaleMetresPerSample: scale, rayStartXMetres } = sampling;
  const halfW = sampling.width * scale / 2, halfH = sampling.height * scale / 2;
  const y = (bounds[1][0] + bounds[1][1]) / 2, z = -(bounds[2][0] + bounds[2][1]) / 2;
  const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, .1, 100);
  camera.position.set(rayStartXMetres, y, z);
  camera.lookAt(rayStartXMetres - 1, y, z);
  const displayCamera = daylight ? new THREE.PerspectiveCamera(33, width / height, .1, 120) : camera;
  if (daylight) {
    // Frame the front from slightly above and to the side, as in the native
    // protection screenshots. Aim above the lower plate to include the gun.
    const focus = new THREE.Vector3(1.1, y - .03, z);
    const heading = THREE.MathUtils.degToRad(17), elevation = THREE.MathUtils.degToRad(11);
    displayCamera.position.copy(focus).addScaledVector(new THREE.Vector3(
      Math.cos(heading) * Math.cos(elevation), Math.sin(elevation), -Math.sin(heading) * Math.cos(elevation)), 12.8);
    displayCamera.lookAt(focus);
  }
  const texture = new THREE.DataTexture(new Uint8Array(mask), sampling.width, sampling.height, THREE.RedFormat);
  texture.magFilter = precise88A || sampling?.nativeGrid ? THREE.NearestFilter : THREE.LinearFilter;
  texture.needsUpdate = true;
  const materials = new Set(), textures = new Set();
  const layers = new Map(decoded.materials.map(material => [material.name, material]));
  const strengths = { value: lower ? 0 : 1 };
  model.traverse(mesh => {
    if (mesh.isMesh) materials.add(mesh.material);
  });
  if (!materials.size) throw Error("Vehicle does not have exterior meshes");
  for (const material of materials) {
    for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) if (map) textures.add(map);
    const source = layers.get(material.name);
    const camo = null, ao = null; // Native renderer owns the current paint/AO material hook.
    if (camo) textures.add(camo);
    if (ao) textures.add(ao);
    material.customProgramCacheKey = () => `${precise88A}:${daylight}:${Boolean(camo)}:${Boolean(ao)}:${source.cutoff}:${source.blend}`;
    const nativeCompile = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = shader => {
      nativeCompile(shader);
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
      if (daylight) {
        // Model-space projection keeps the frontal result on the same panel
        // when the display camera exposes the roof, side and barrel.
        shader.vertexShader = `attribute float frontalPaint;
          varying vec4 vWeakWorld;
          varying float vWeakPart;
          ${shader.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
            vWeakWorld = vec4((modelMatrix * vec4(transformed, 1.0)).xyz, (mat3(modelMatrix) * normal).x);
            vWeakPart = frontalPaint;`);
        shader.uniforms.weakFrontalGrid = { value: new THREE.Vector4(z, y, halfW * 2, halfH * 2) };
        shader.fragmentShader = `varying vec4 vWeakWorld;
          varying float vWeakPart;
          uniform vec4 weakFrontalGrid;
          ${shader.fragmentShader}`.replace("#include <colorspace_fragment>", `#include <colorspace_fragment>
            vec2 uv = vec2(.5) + (weakFrontalGrid.xy - vWeakWorld.zy) / weakFrontalGrid.zw;
            if (vWeakPart > .5 && vWeakWorld.w > .04 && all(greaterThanEqual(uv, vec2(0))) && all(lessThan(uv, vec2(1)))) {
              float fade = smoothstep(.04, .24, vWeakWorld.w);
              float coverage = texture2D(weakPatch, uv).r * patchOpacity * fade;
              float shade = smoothstep(.1, .56, dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722)));
              vec3 green = mix(vec3(9,142,0), vec3(19,235,0), shade) / 255.0;
              gl_FragColor.rgb = mix(gl_FragColor.rgb, green, .74 * coverage);
            }`);
      } else if (precise88A) {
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
  let backdrop;
  try {
    if (daylight) {
      const bytes = new Uint8Array(await fetch("/portrait-garage.glb").then(checked).then(response => response.arrayBuffer()));
      backdrop = await decodeGarage({ "garage.glb": bytes }, bounds[1][0] - .015, undefined, "tank");
      scene.background = new THREE.Color(0xa1b4bc);
      scene.fog = new THREE.Fog(0xa1b4bc, 30, 75);
      scene.add(backdrop);
    }
    renderer.render(scene, camera);
    if (lower) {
      const neutral = portraitPixels(width, height);
      strengths.value = 1;
      for (const material of materials) material.needsUpdate = true;
      renderer.render(scene, camera);
      detailAudit.lowerHull = auditLower(neutral, portraitPixels(width, height), lower, sampling, mask, width, height, daylight);
    }
    if (displayCamera !== camera) renderer.render(scene, displayCamera);
    return { image: renderer.domElement.toDataURL(precise88A ? "image/png" : "image/webp", 0.91).split(",")[1], box: new THREE.Box3().setFromObject(model), triangles: renderer.info.render.triangles, detailAudit };
  } finally {
    if (backdrop) {
      const garageTextures = new Set();
      backdrop.traverse(mesh => {
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const map of [mesh.material.map, mesh.material.normalMap, mesh.material.roughnessMap, mesh.material.metalnessMap])
          if (map) garageTextures.add(map);
        mesh.material.dispose();
      });
      for (const map of garageTextures) map.dispose();
    }
    scene.remove(model);
    model.traverse(mesh => mesh.geometry?.dispose());
    for (const item of [...materials, ...textures, texture]) item.dispose();
  }
};
