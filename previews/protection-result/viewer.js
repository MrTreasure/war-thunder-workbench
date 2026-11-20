import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mirrorZ, transformPoint } from "./geometry.mjs";
import { createRenderScheduler } from "./render-scheduler.mjs";
import { batchExterior, batchInterior } from "./render-models.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createModelCache } from "./model-cache.mjs";
import { attachAnalysis } from "./analysis.js";
import { decodeGarage, garagePlacement } from "./garage.mjs";
import { attachResourceManager } from "./resource-manager.mjs";
import { configureLighting, createQualityRenderer, useEnhancedRendering, captureGarageEnvironment } from "./render-quality.mjs";

const stage = document.querySelector("#stage");
attachResourceManager(MODEL_ASSETS);
const status = document.querySelector("#model-status");
const loading = document.querySelector("#model-loading"),
  loadingText = document.querySelector("#loading-text"),
  meter = document.querySelector("#loading-meter"),
  loadingDetail = document.querySelector("#loading-detail");
const paint = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function phase(text, value, total, detail = "") {
  loadingText.textContent = text;
  loadingDetail.textContent = detail;
  if (Number.isFinite(value) && total > 0) {
    meter.max = total;
    meter.value = value;
  } else meter.removeAttribute("value");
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
    quality: "LOD 1 / 1024",
  };
  const scene = new THREE.Scene(),
    effectScene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(36, 1, 0.05, 180);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  let roomEnvironmentTarget, garageEnvironmentTarget;
  if (!software) {
    const generator = new THREE.PMREMGenerator(renderer),
      room = new RoomEnvironment();
    roomEnvironmentTarget = generator.fromScene(room, 0.04);
    scene.environment = roomEnvironmentTarget.texture;
    room.dispose();
    generator.dispose();
  }
  const lighting = configureLighting(renderer, scene, software);
  const qualityRenderer = createQualityRenderer(renderer, scene, camera);
  let shadowDirty = true;
  const base = new URL(".", document.baseURI),
    quality = document.querySelector("#render-quality");
  const cache = createModelCache(MODEL_ASSETS, base, undefined, undefined, {
    onProgress(e) {
      const labels = {
        cache: "检查本地模型缓存…",
        verify: "校验资源完整性…",
        cached: "已读取本地缓存",
        store: "保存本地缓存…",
      };
      if (e.stage === "download")
        phase(
          e.name === HD_ARCHIVE ? "下载原始高清模型与贴图" : "下载模型与内饰",
          e.loaded,
          e.total,
          `${(e.loaded / 1048576).toFixed(1)} / ${(e.total / 1048576).toFixed(1)} MiB · ${Math.floor((e.loaded / e.total) * 100)}%`,
        );
      else phase(labels[e.stage]);
    },
  });
  async function loadExterior(files) {
    const loader = new GLTFLoader(),
      images = new THREE.TextureLoader(),
      decoded = new Set(),
      total = Object.keys(files).filter((n) => n.endsWith(".webp")).length;
    loader.manager = new THREE.LoadingManager();
    loader.manager.addHandler(/^surface\.[0-9a-f]{16}\.webp$/, {
      load(url, ready, _progress, failed) {
        const name = new URL(url, base).pathname.split("/").pop();
        (async () => {
          const bytes = files[name];
          if (!bytes) throw Error("缺少贴图");
          const local = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
          try {
            const texture = await images.loadAsync(local);
            texture.anisotropy = software
              ? 1
              : Math.min(8, renderer.capabilities.getMaxAnisotropy());
            decoded.add(name);
            phase("解析材质贴图", decoded.size, total, `${decoded.size} / ${total} 张`);
            ready(texture);
          } finally {
            URL.revokeObjectURL(local);
          }
        })().catch(failed);
      },
    });
    const bytes = files["exterior.glb"];
    const parsed = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      base.href,
    );
    if (software) {
      const replacements = new Map();
      parsed.scene.traverse((mesh) => {
        if (!mesh.isMesh) return;
        let material = replacements.get(mesh.material);
        if (!material) {
          const m = mesh.material;
          material = new THREE.MeshLambertMaterial({
            name: m.name,
            color: m.color,
            map: m.map,
            alphaMap: m.alphaMap,
            transparent: m.transparent,
            opacity: m.opacity,
            alphaTest: m.alphaTest,
            side: m.side,
          });
          replacements.set(m, material);
        }
        mesh.material = material;
      });
      for (const m of replacements.keys()) m.dispose();
    }
    const batched = batchExterior(parsed.scene);
    batched.traverse(mesh => { if (mesh.isMesh) { mesh.castShadow = !software; mesh.receiveShadow = !software; } });
    return batched;
  }
  const files = await unpack(await cache.read(MODEL_ARCHIVE));
  phase("整理模型…");
  await paint();
  const data = JSON.parse(new TextDecoder().decode(files["protection-data.json"]));
  const exterior = new THREE.Group();
  let activeModel = await loadExterior(files);
  exterior.add(activeModel);
  const motionBytes = files["motion.glb"];
  const motion = batchExterior((await new GLTFLoader().parseAsync(
    motionBytes.buffer.slice(motionBytes.byteOffset, motionBytes.byteOffset + motionBytes.byteLength), base.href)).scene);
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
  const bytes = files["interior.glb"];
  const inside = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    base.href,
  );
  const interior = batchInterior(
    inside.scene,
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
  let ready = false,
    interacting = false,
    dynamic = false,
    resourceQuality = "smooth";
  const mainScheduler = createRenderScheduler(() => {
    if (!ready) return;
    const t = performance.now();
    const state = analysis.renderState();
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
    if (!ready) return;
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
    datasetId: MODEL_ASSETS[MODEL_ARCHIVE].sha256,
    model: exterior,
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
  phase("准备计算引擎…");
  await analysis.whenReady;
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
    const mats = new Set(),
      textures = new Set();
    root.traverse((m) => {
      if (m.isMesh) {
        m.geometry.dispose();
        mats.add(m.material);
      }
    });
    for (const m of mats) {
      for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
      m.dispose();
    }
    textures.forEach((t) => t.dispose());
  }
  quality.disabled = false;
  quality.onchange = async () => {
    const next = quality.value;
    if (next === resourceQuality) {
      resize();
      return;
    }
    quality.disabled = true;
    loading.hidden = false;
    try {
      const pack = await unpack(await cache.read(next === "detail" ? HD_ARCHIVE : MODEL_ARCHIVE));
      const nextModel = await loadExterior(pack);
      const previous = activeModel;
      bindMotionMaterials(nextModel);
      exterior.remove(previous);
      exterior.add(nextModel);
      await renderer.compileAsync(scene, camera);
      activeModel = nextModel;
      shadowDirty = true;
      activeModel.visible = !motion.visible;
      disposeModel(previous);
      resourceQuality = next;
      resourceStats(activeModel);
      metrics.quality = next === "detail" ? "LOD 0 / 原始贴图 2048" : "LOD 1 / 1024";
      try {
        localStorage.setItem("wt-protection-quality-v1", next);
      } catch {}
      resize();
      await paint();
      loading.hidden = true;
    } catch {
      quality.value = resourceQuality;
      phase("画质资源加载失败，请重新选择重试");
    } finally {
      quality.disabled = false;
    }
  };
  try {
    if (localStorage.getItem("wt-protection-quality-v1") === "detail") {
      quality.value = "detail";
      void quality.onchange();
    }
  } catch {}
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
  const garageStatus = document.createElement("div");
  garageStatus.className = "garage-status";
  garageStatus.setAttribute("role", "status");
  garageStatus.textContent = "正在准备原始车库…";
  stage.append(garageStatus);
  const garageButton = document.createElement("button");
  garageButton.textContent = "车库加载中";
  garageButton.disabled = true;
  quality.parentElement.append(garageButton);
  const garageCache = createModelCache(MODEL_ASSETS, base, undefined, undefined, {
    onProgress(event) {
      garageStatus.textContent = event.stage === "download"
        ? `下载原始车库 ${(event.loaded / 1048576).toFixed(1)} / ${(event.total / 1048576).toFixed(1)} MiB · ${Math.floor(event.loaded / event.total * 100)}%`
        : event.stage === "cached" ? "已读取车库缓存" : "正在校验原始车库资源…";
    },
  });
  async function loadGarageBackground() {
    let garage;
    garageStatus.hidden = false;
    try {
      const files = await unpack(await garageCache.read(GARAGE_ARCHIVE), text => { garageStatus.textContent = text; });
      garageStatus.textContent = "正在解析车库模型与贴图…";
      const placement = garagePlacement(data.collision.nodes);
      garage = await decodeGarage(files, placement.floorY, placement.points);
      metrics.garage = `原始车库 · ${garage.children[0].children.length} 个材质批次`;
      scene.add(garage);
      if (!software) {
        garageStatus.textContent = "采集车库反射环境…";
        try {
          garageEnvironmentTarget?.dispose();
          garageEnvironmentTarget = captureGarageEnvironment(renderer, garage, Object.values(lighting));
        } catch { metrics.environment = "车库环境采集失败，使用基础环境"; }
      }
      const setGarage = enabled => {
        garage.visible = enabled;
        floor.visible = grid.visible = !enabled;
        scene.background = enabled ? new THREE.Color(0x66716e) : null;
        scene.fog = enabled ? new THREE.Fog(0x66716e, 65, 135) : null;
        scene.environment = (enabled ? garageEnvironmentTarget?.texture : null) ?? roomEnvironmentTarget?.texture ?? null;
        shadowDirty = true;
        garageButton.textContent = enabled ? "车库：开" : "车库：关";
        garageButton.setAttribute("aria-pressed", String(enabled));
        draw();
      };
      setGarage(true);
      garageStatus.textContent = "正在准备车库材质…";
      await renderer.compileAsync(scene, camera);
      garageButton.disabled = false;
      garageButton.onclick = () => setGarage(!garage.visible);
      if (software) {
        controls.addEventListener("start", () => { garage.visible = false; draw(); });
        controls.addEventListener("end", () => { garage.visible = garageButton.getAttribute("aria-pressed") === "true"; draw(); });
      }
      garageStatus.hidden = true;
      draw();
    } catch (error) {
      if (garage) { scene.remove(garage); disposeModel(garage); }
      floor.visible = grid.visible = true;
      scene.background = scene.fog = null;
      scene.environment = roomEnvironmentTarget?.texture ?? null;
      shadowDirty = true;
      draw();
      garageStatus.textContent = `车库加载失败：${error.message}；载具分析仍可使用。`;
      garageButton.textContent = "重试车库";
      garageButton.disabled = false;
      garageButton.onclick = () => { garageButton.disabled = true; void loadGarageBackground(); };
    }
  }
  void loadGarageBackground();
  renderer.domElement.addEventListener("webglcontextlost", () => {
    status.textContent = "图形上下文已断开，请刷新重试。";
    document.querySelector("#poster").hidden = false;
    turn.disabled = home.disabled = true;
  });
  window.addEventListener("pagehide", () => {
    mainScheduler.cancel();
    effectScheduler.cancel();
    qualityRenderer.dispose();
    roomEnvironmentTarget?.dispose(); garageEnvironmentTarget?.dispose();
  });
}
openModel().catch((error) => {
  phase("模型加载失败，请刷新重试", undefined, undefined, error.message);
  status.textContent = "3D 加载失败，现显示官方外观图。";
});
