import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mirrorZ, transformPoint } from "./geometry.mjs";
import { createRenderScheduler } from "./render-scheduler.mjs";
import { batchInterior } from "./render-models.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createModelCache } from "./model-cache.mjs";
import { attachAnalysis } from "./analysis.js";
import { decodeGarage, garagePlacement } from "./garage.mjs";
import { attachGarageEnvironment, decodeGarageEnvironment } from "./garage-environment.mjs";
import { attachResourceManager } from "./resource-manager.mjs";
import { configureLighting, createQualityRenderer, useEnhancedRendering } from "./render-quality.mjs";
import { authorizeProtection, switchLoadedVehicle } from "./protection-access.mjs";
import { createNativeLoader, nativeExterior, nativeInterior } from "./native-models.js";

import { createFrontalMapDisplay } from "./frontal-map-render.mjs";
import { attachLoadingProgress } from "./loading-progress.mjs";
import driveTuning from "../../data/test-drive-tuning.json" with { type: "json" };
let loadProgress;
async function boot() {
const nativeRegistry = NATIVE_REGISTRY;
const registry = { ...nativeRegistry, targets: { ...nativeRegistry.targets }, wasm: NATIVE_WASM_FILE,
  garageArchives: GARAGE_ARCHIVES, garageEnvironment: GARAGE_ENVIRONMENT_FILE };
const requestedTarget = new URL(location.href).searchParams.get("vehicle");
const targetId = Object.hasOwn(registry.targets, requestedTarget) ? requestedTarget : registry.defaultVehicleId;
const plannedTarget = registry.targets[targetId];
const garageArchive = GARAGE_ARCHIVES[plannedTarget.garagePlace];
loadProgress = attachLoadingProgress(MODEL_ASSETS, [plannedTarget.parameterResource, plannedTarget.pack, plannedTarget.collisionPack, plannedTarget.interiorPack, plannedTarget.descriptor, registry.wasm, garageArchive, registry.garageEnvironment, ...Object.values(plannedTarget.textures).map(t => (t.hq ?? t.base).key)]);
if (PROTECTION_ACCESS_REQUIRED) {
  const data = await authorizeProtection(targetId, document.querySelector("#loading-text"), registry.targets[targetId], MODEL_ASSETS, loadProgress.event);
  registry.targets[targetId] = { ...registry.targets[targetId], data };
}
loadProgress.done(0);
const selectedTarget = registry.targets[targetId];
document.querySelector("#target-name").textContent = selectedTarget.name;
document.querySelector("header p").remove();
document.title = `${selectedTarget.name} · 防护分析`;
document.querySelector("footer > a").href = selectedTarget.data.display.wikiUrl;

const stage = document.querySelector("#stage");
attachResourceManager(MODEL_ASSETS, registry, targetId, PROTECTION_ACCESS_REQUIRED ? { onSelect: switchLoadedVehicle } : {});
const status = document.querySelector("#model-status");
const loading = document.querySelector("#model-loading"),
  loadingText = document.querySelector("#loading-text"),
  loadingDetail = document.querySelector("#loading-detail");
const paint = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function phase(text, _value, _total, detail = "") {
  loadingText.textContent = text;
  loadingDetail.textContent = detail;
  loadProgress.phase(text);
}
function unpack(bytes, showPhase = phase) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(LOAD_WORKER_FILE, document.baseURI));
    worker.onmessage = ({ data }) => {
      if (data.type === "phase") showPhase(data.phase);
      if (data.type === "complete") {
        worker.terminate();
        resolve(data.files);
      }
      if (data.type === "error") {
        worker.terminate();
        reject(Error(data.message));
      }
    };
    worker.onerror = () => {
      worker.terminate();
      reject(Error("模型解压失败"));
    };
    worker.postMessage(bytes, [bytes]);
  });
}
async function openModel() {
  phase("初始化图形设备…");
  await paint();
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const effectRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
  effectRenderer.setClearColor(0, 0);
  effectRenderer.domElement.className = "effects-layer";
  effectRenderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.inert = true;
  renderer.domElement.style.pointerEvents = "none";
  stage.prepend(renderer.domElement);
  stage.append(effectRenderer.domElement);
  const gl = renderer.getContext(),
    ext = gl.getExtension("WEBGL_debug_renderer_info");
  const rendererName = ext
    ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  const software = /swiftshader|llvmpipe|software|softpipe/i.test(rendererName);
  const metrics = {
    renderer: rendererName,
    software,
    baseFrames: 0,
    effectFrames: 0,
    baseMs: 0,
    effectMs: 0,
    workerMs: 0,
    roundTripMs: 0,
    uiMs: 0,
    quality: "LOD 1 / 基础贴图",
  };
  const scene = new THREE.Scene(),
    effectScene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(36, 1, 0.05, 420);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  // The orbit target is above the vehicle support plane; keep the camera at its height or higher.
  controls.maxPolarAngle = Math.PI / 2;
  let roomEnvironmentTarget;
  if (!software) {
    const generator = new THREE.PMREMGenerator(renderer),
      room = new RoomEnvironment();
    roomEnvironmentTarget = generator.fromScene(room, 0.04);
    scene.environment = roomEnvironmentTarget.texture;
    room.dispose();
    generator.dispose();
  }
  configureLighting(renderer, scene, software, targetId);
  const qualityRenderer = createQualityRenderer(renderer, scene, camera);
  let shadowDirty = true;
  const base = new URL(".", document.baseURI),
    quality = document.querySelector("#render-quality");
  const initialDetail = true;
  quality.value = "detail";
  quality.hidden = true;
  const garageCache = createModelCache(MODEL_ASSETS, base, undefined, undefined, { onProgress: loadProgress.event });
  const downloadGarage = () => garageCache.read(garageArchive).then(bytes => ({ bytes }), error => ({ error }));
  const downloadLandscape = () => garageCache.read(registry.garageEnvironment).then(bytes => ({ bytes }), error => ({ error }));
  let garageDownload = null, landscapeDownload = null, backgroundView = null;
  const loadNative = createNativeLoader(registry, MODEL_ASSETS, base, phase, loadProgress);
  const decoded = await loadNative(targetId, initialDetail);
  metrics.quality = initialDetail ? "LOD 0 / 原始贴图 2048" : "LOD 1 / 基础贴图";
  phase("整理模型…");
  await paint();
  const data = decoded.data;
  const frontalMapDisplay = createFrontalMapDisplay(data.vehicleId, { exterior: true });
  const nativeOptions = { software, frontalMapDisplay, anisotropy: software ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy()) };
  const exterior = new THREE.Group();
  const activeModel = nativeExterior(decoded, nativeOptions);
  exterior.add(activeModel);
  const motion = nativeExterior(decoded, { ...nativeOptions, motion: true, sharedMaterials: activeModel });
  function bindMotionMaterials(root) {
    const materials = new Map();
    root.traverse((m) => { if (m.isMesh) materials.set(m.material.name, m.material); });
    motion.traverse((m) => {
      if (!m.isMesh) return;
      const name = m.userData.materialName ?? m.material.name;
      m.userData.materialName = name;
      if (!materials.has(name)) throw Error("拖动模型材质不匹配");
      if (!m.userData.sharedMaterial) m.material.dispose();
      m.material = materials.get(name);
      m.userData.sharedMaterial = true;
    });
  }
  bindMotionMaterials(activeModel);
  motion.visible = false;
  exterior.add(motion);
  scene.add(exterior);
  function resourceStats(root) {
    let triangles = 0,
      textureEdge = 0;
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
      const image = mesh.material.map?.image;
      if (image) textureEdge = Math.max(textureEdge, image.width, image.height);
    });
    metrics.triangles = triangles;
    metrics.textureEdge = textureEdge;
  }
  resourceStats(activeModel);
  const interior = batchInterior(
    nativeInterior(decoded),
    data.parts,
    data.collision.nodes.filter((n) => data.rendering.xrayFallbackParts.includes(n.name)),
  );
  const bounds = new THREE.Box3().setFromObject(activeModel);
  // Frame the physical vehicle, rather than letting thin visual antennas make
  // the hull occupy only a small fraction of the available viewport.
  const framingBounds = new THREE.Box3(), framingPoint = new THREE.Vector3();
  for (const node of data.collision.nodes) {
    if (node.enabled === false || !data.parts[node.name]) continue;
    for (const point of node.positions)
      framingBounds.expandByPoint(framingPoint.fromArray(mirrorZ(transformPoint(point, node.transform))));
  }
  const sphere = framingBounds.getBoundingSphere(new THREE.Sphere());
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshLambertMaterial({ color: 0x1a2524 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = bounds.min.y - 0.035;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(30, 30, 0x687069, 0x3c4741);
  grid.position.y = floor.position.y + 0.005;
  grid.material.transparent = true;
  grid.material.opacity = 0.25;
  scene.add(grid);
  let ready = false, driveSession = null,
    interacting = false,
    dynamic = false;
  const mainScheduler = createRenderScheduler(() => {
    if (!ready || driveSession) return;
    const t = performance.now();
    const state = analysis.renderState();
    backgroundView?.(state.mode === "exterior");
    const enhanced = useEnhancedRendering({ software, detail: quality.value === "detail", moving: dynamic, ...state });
    if (shadowDirty && state.mode !== "internal") { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    qualityRenderer.render(enhanced);
    metrics.shading = enhanced ? "PBR / 接触阴影 / 半分辨率 N8AO / SMAA" : software ? "软件渲染 · 轻量显示" : "PBR / 缓存接触阴影";
    metrics.baseMs = performance.now() - t;
    metrics.baseFrames++;
    metrics.width = gl.drawingBufferWidth;
    metrics.height = gl.drawingBufferHeight;
  });
  const effectScheduler = createRenderScheduler(() => {
    if (!ready || driveSession) return;
    const t = performance.now();
    effectRenderer.render(effectScene, camera);
    metrics.effectMs = performance.now() - t;
    metrics.effectFrames++;
  });
  const draw = mainScheduler.draw,
    drawEffects = effectScheduler.draw;
  function resize() {
    const pixels = stage.clientWidth * stage.clientHeight;
    let ratio =
      quality.value === "detail"
        ? Math.min(devicePixelRatio, 2)
        : Math.min(devicePixelRatio, 1, Math.sqrt(1000000 / Math.max(1, pixels)));
    if (dynamic)
      ratio = Math.min(ratio, Math.sqrt((software ? 500000 : 1600000) / Math.max(1, pixels)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    qualityRenderer.resize(stage.clientWidth, stage.clientHeight, ratio);
    effectRenderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    effectRenderer.setSize(stage.clientWidth, stage.clientHeight, false);
    camera.aspect = stage.clientWidth / stage.clientHeight;
    camera.updateProjectionMatrix();
    draw();
    drawEffects();
  }
  function reset() {
    controls.target.copy(sphere.center);
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const facing = new THREE.Vector3(0.85, 0.35, 0.75).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up, facing).normalize();
    const vertical = new THREE.Vector3().crossVectors(facing, right).normalize();
    let dist = 0;
    for (const x of [framingBounds.min.x, framingBounds.max.x])
      for (const y of [framingBounds.min.y, framingBounds.max.y])
        for (const z of [framingBounds.min.z, framingBounds.max.z]) {
          const corner = new THREE.Vector3(x, y, z).sub(sphere.center);
          dist = Math.max(dist, corner.dot(facing) + Math.max(
            Math.abs(corner.dot(right)) / (Math.tan(half) * camera.aspect),
            Math.abs(corner.dot(vertical)) / Math.tan(half)) * 1.08);
        }
    controls.minDistance = sphere.radius * 0.35;
    controls.maxDistance = dist * 3;
    camera.position
      .copy(sphere.center)
      .addScaledVector(facing, dist);
    controls.update();
    draw();
    drawEffects();
  }
  controls.addEventListener("start", () => {
    interacting = true;
  });
  controls.addEventListener("end", () => {
    interacting = false;
    if (dynamic) {
      dynamic = false;
      activeModel.visible = true;
      motion.visible = false;
      resize();
    }
  });
  controls.addEventListener("change", () => {
    if (interacting && !dynamic) {
      dynamic = true;
      if (software) { activeModel.visible = false; motion.visible = true; }
      resize();
    }
    draw();
    drawEffects();
  });
  new ResizeObserver(resize).observe(stage);
  resize();
  reset();
  const analysis = attachAnalysis({
    data,
    datasetId: selectedTarget.dataSha256,
    model: exterior,
    frontalMapDisplay,
    interior,
    scene,
    effectScene,
    camera,
    controls,
    canvas: renderer.domElement,
    draw,
    drawEffects,
    metrics,
  });
  loadProgress.done(3);
  phase("准备 GPU 材质…");
  await paint();
  await analysis.warmup(
    async () => {
      await renderer.compileAsync(scene, camera);
      renderer.render(scene, camera);
    },
    async () => {
      await effectRenderer.compileAsync(effectScene, camera);
      effectRenderer.render(effectScene, camera);
    },
  );
  if (software) {
    activeModel.visible = false;
    motion.visible = true;
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    activeModel.visible = true;
    motion.visible = false;
  }
  loadProgress.done(4);
  phase("准备计算引擎…");
  await analysis.whenReady;
  loadProgress.done(5);
  ready = true;
  draw();
  drawEffects();
  await paint();
  analysis.activate();
  renderer.domElement.inert = false;
  renderer.domElement.style.pointerEvents = "";
  loading.hidden = true;
  document.querySelector("#poster").hidden = true;
  function disposeModel(root) {
    const mats = new Set();
    root.traverse((m) => {
      if (m.isMesh) {
        m.geometry.dispose();
        mats.add(m.material);
      }
    });
    disposeMaterials(mats);
  }
  function disposeMaterials(mats) {
    const textures = new Set();
    for (const m of mats) {
      for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
      m.dispose();
    }
    textures.forEach((t) => t.dispose());
  }
  const turn = document.querySelector("#turn"),
    home = document.querySelector("#reset");
  turn.disabled = home.disabled = false;
  home.onclick = reset;
  turn.onclick = () => {
    camera.position
      .sub(controls.target)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4)
      .add(controls.target);
    controls.update();
  };
  status.textContent = software
    ? "软件渲染 · 拖动采用轻量模型，停止恢复所选画质"
    : "移动瞄准 / 点击发射 / 拖动旋转 / 滚轮缩放";
  if (targetId === "ussr_t_80ud") {
    const driveButton = document.createElement("button");
    driveButton.type = "button";
    driveButton.textContent = "试驾";
    home.after(driveButton);
    driveButton.onclick = async () => {
      if (driveSession) return;
      driveButton.disabled = true;
      driveButton.textContent = "正在准备试驾…";
      status.textContent = "正在准备 T‑80UD 试驾场…";
      let vehicle;
      const materials = new Set();
      try {
        const { startTestDrive, driveRigFromNodes } = await import("./test-drive.mjs");
        await paint();
        const rig = driveRigFromNodes(decoded.exterior.metadata.nodes);
        vehicle = nativeExterior(decoded, { ...nativeOptions, frontalMapDisplay: null, articulated: true });
        vehicle.traverse(mesh => { if (mesh.isMesh) materials.add(mesh.material); });
        mainScheduler.cancel();
        effectScheduler.cancel();
        const session = startTestDrive({ host: stage, vehicle, rig, tuning: driveTuning[targetId], onExit: () => {
          driveSession.dispose();
          driveSession = null;
          status.textContent = "试驾已结束";
          driveButton.focus();
          draw();
          drawEffects();
        } });
        driveSession = { dispose() { session.dispose(); disposeMaterials(materials); materials.clear(); } };
        vehicle = null;
      } catch (error) {
        vehicle?.traverse(mesh => { if (mesh.isMesh) mesh.geometry.dispose(); });
        disposeMaterials(materials);
        draw();
        drawEffects();
        status.textContent = `试驾暂不可用：${error.message}`;
      } finally {
        driveButton.disabled = false;
        driveButton.textContent = "试驾";
      }
    };
  }
  const garageStatus = document.createElement("div");
  garageStatus.className = "garage-status";
  garageStatus.setAttribute("role", "status");
  garageStatus.textContent = "正在准备原始车库…";
  stage.append(garageStatus);
  const garageButton = document.createElement("button");
  garageButton.textContent = "车库加载中";
  garageButton.disabled = true;
  quality.parentElement.append(garageButton);
  async function loadGarageBackground() {
    let garage;
    garageStatus.hidden = false;
    try {
      loadProgress.phase("准备车库背景…");
      garageDownload ??= downloadGarage();
      const downloaded = await garageDownload;
      if (downloaded.error) throw downloaded.error;
      const files = await unpack(downloaded.bytes, text => { garageStatus.textContent = text; loadProgress.phase(text); });
      garageStatus.textContent = "正在解析车库模型与贴图…";
      const placement = garagePlacement(data.collision.nodes);
      garage = await decodeGarage(files, placement.floorY, placement.points, plannedTarget.garagePlace);
      metrics.garage = `原始车库 · ${garage.children[0].children.length} 个材质批次`;
      let outdoors;
      try {
        garageStatus.textContent = "正在准备地形与远景…";
        loadProgress.phase(garageStatus.textContent);
        landscapeDownload ??= downloadLandscape();
        const landscapeResource = await landscapeDownload;
        if (landscapeResource.error) throw landscapeResource.error;
        const landscape = await decodeGarageEnvironment(await unpack(landscapeResource.bytes, () => {}));
        outdoors = attachGarageEnvironment(garage, landscape, !software);
        metrics.garage += " · 原始地形与远景";
      } catch (error) {
        metrics.garage += ` · 远景未载入（${error.message}）`;
        loadProgress.skip([registry.garageEnvironment]);
      }
      scene.add(garage);
      // Keep the same IBL for the vehicle before/after the scene arrives.
      // Outdoor scenery only changes the backdrop and distance fog.
      let requestedGarage = true, lastVisible = null;
      backgroundView = exteriorView => {
        const enabled = requestedGarage && exteriorView;
        if (enabled === lastVisible) return;
        lastVisible = enabled;
        garage.visible = enabled;
        floor.visible = grid.visible = !enabled && exteriorView;
        scene.background = enabled ? outdoors?.background ?? new THREE.Color(0x66716e) : null;
        scene.fog = enabled ? outdoors?.fog ?? new THREE.Fog(0x66716e, 65, 135) : null;
        shadowDirty = true;
      };
      const setGarage = (enabled, redraw = true) => {
        requestedGarage = enabled;
        const state = analysis.renderState();
        backgroundView(state.mode === "exterior");
        garageButton.textContent = enabled ? "车库：开" : "车库：关";
        garageButton.setAttribute("aria-pressed", String(enabled));
        if (redraw) draw();
      };
      setGarage(true, false);
      garageStatus.textContent = "正在准备车库材质…";
      await renderer.compileAsync(scene, camera);
      garageButton.disabled = false;
      garageButton.onclick = () => setGarage(!requestedGarage);
      if (software) {
        controls.addEventListener("start", () => {
          if (outdoors) outdoors.setReduced(true); else garage.visible = false;
          draw();
        });
        controls.addEventListener("end", () => {
          outdoors?.setReduced(false);
          lastVisible = null;
          const state = analysis.renderState();
          backgroundView(state.mode === "exterior");
          draw();
        });
      }
      loadProgress.done(6);
      loadProgress.phase(outdoors ? "全部资源已就绪" : "展位已就绪，远景未载入");
      garageStatus.hidden = true;
      draw();
    } catch (error) {
      if (garage) { scene.remove(garage); disposeModel(garage); }
      floor.visible = grid.visible = true;
      scene.background = scene.fog = null;
      shadowDirty = true;
      draw();
      garageStatus.textContent = `车库加载失败：${error.message}；载具分析仍可使用。`;
      loadProgress.fail(garageStatus.textContent);
      garageButton.textContent = "重试车库";
      garageButton.disabled = false;
      garageButton.onclick = () => { garageButton.disabled = true; garageDownload = null; landscapeDownload = null; void loadGarageBackground(); };
    }
  }
  // Start secondary scenery after the usable vehicle and analysis controls have
  // painted. It must not compete with their first download or block analysis.
  let backgroundCancelled = false;
  const startBackground = () => { if (!backgroundCancelled) void loadGarageBackground(); };
  const backgroundTask = typeof requestIdleCallback === "function"
    ? requestIdleCallback(startBackground, { timeout: 1500 }) : setTimeout(startBackground, 0);
  renderer.domElement.addEventListener("webglcontextlost", () => {
    status.textContent = "图形上下文已断开，请刷新重试。";
    document.querySelector("#poster").hidden = false;
    turn.disabled = home.disabled = true;
  });
  window.addEventListener("pagehide", () => {
    backgroundCancelled = true;
    if (typeof cancelIdleCallback === "function") cancelIdleCallback(backgroundTask); else clearTimeout(backgroundTask);
    driveSession?.dispose();
    mainScheduler.cancel();
    effectScheduler.cancel();
    qualityRenderer.dispose();
    roomEnvironmentTarget?.dispose();
  });
}
openModel().catch((error) => {
  loadProgress.fail(error.message);
  phase("模型加载失败，请刷新重试", undefined, undefined, error.message);
  status.textContent = "3D 加载失败，现显示官方外观图。";
});

}
boot().catch(error => {
  loadProgress?.fail(error.message);
  document.querySelector("#loading-text").textContent = error.message || "无法进入击毁分析，请从弱点页重试。";
  const link = document.createElement("a"); link.textContent = "返回工作台（登录或获取红票）";
  link.href = "https://render.mrtreasure.cc/war-thunder-trees/#/weakpoints"; link.className = "analysis-login-link";
  document.querySelector("#model-loading").append(link);
  document.querySelector("#loading-meter").hidden = true;
});
