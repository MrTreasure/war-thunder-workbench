import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { N8AOPass } from "n8ao";
import { liveLayerVehicle } from "./native-material-layers.mjs";

export function useEnhancedRendering({ software, detail, moving, mode, map }) {
  return !software && detail && !moving && mode === "exterior" && !map;
}

export function configureLighting(renderer, scene, software, vehicleId) {
  const layeredExterior = vehicleId === liveLayerVehicle;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = !software;
  const ambient = new THREE.HemisphereLight(0xc9d6df, layeredExterior ? 0x777b73 : 0x41423c, layeredExterior ? 1.12 : 0.65);
  const key = new THREE.DirectionalLight(0xffefd8, 2.3);
  key.position.set(7, 12, 5);
  key.castShadow = !software;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.5, far: 35 });
  key.shadow.bias = -0.00015;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 2;
  const fill = new THREE.DirectionalLight(0xb5c6dd, layeredExterior ? 0.78 : 0.4);
  fill.position.set(-6, 4, -4);
  scene.add(ambient, key, key.target, fill);
  scene.environmentIntensity = 0.65;
  return { ambient, key, fill };
}

export function createQualityRenderer(renderer, scene, camera) {
  let composer, ao, smaa, output, width = 1, height = 1, ratio = 1, appliedSize = "";
  function resize(w, h, pixelRatio) {
    width = w; height = h; ratio = pixelRatio;
  }
  function applySize() {
    const key = `${width}:${height}:${ratio}`;
    if (key === appliedSize) return;
    composer.setPixelRatio(ratio); composer.setSize(width, height); appliedSize = key;
  }
  return {
    resize,
    render(enhanced) {
      if (!enhanced) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      if (!composer) {
        composer = new EffectComposer(renderer);
        ao = new N8AOPass(scene, camera, 1, 1);
        ao.setQualityMode("Low");
        Object.assign(ao.configuration, { halfRes: true, aoRadius: 0.45, distanceFalloff: 1,
          intensity: 1.1, gammaCorrection: false, accumulate: false });
        smaa = new SMAAPass(); output = new OutputPass();
        composer.addPass(ao); composer.addPass(smaa); composer.addPass(output);
      }
      applySize();
      // No perpetual render loop or accumulation: only render on scene changes.
      composer.render();
    },
    dispose() { ao?.dispose(); smaa?.dispose(); output?.dispose(); composer?.dispose(); },
  };
}

export function captureGarageEnvironment(renderer, garage, lights) {
  const capture = new THREE.Scene();
  capture.background = new THREE.Color(0x505b60);
  capture.add(garage.clone(true), ...lights.map(light => light.clone()));
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const camera = new THREE.CubeCamera(0.1, 130, target);
  camera.position.set(0, 1.8, 0);
  const shadows = renderer.shadowMap.enabled;
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    renderer.shadowMap.enabled = false;
    camera.update(renderer, capture);
    return generator.fromCubemap(target.texture);
  } finally {
    renderer.shadowMap.enabled = shadows;
    target.dispose(); generator.dispose();
  }
}
