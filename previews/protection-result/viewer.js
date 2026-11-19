import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createRenderScheduler } from "./render-scheduler.mjs";
import { batchExterior, batchInterior } from "./render-models.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createModelCache } from "./model-cache.mjs";
import { attachAnalysis } from "./analysis.js";

const stage = document.querySelector("#stage");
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
function unpack(bytes) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(LOAD_WORKER_FILE, document.baseURI));
    worker.onmessage = ({ data }) => {
      if (data.type === "phase") phase(data.phase);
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
  renderer.domElement.setAttribute("aria-label", "豹 2A4 三维外观，可拖动旋转，滚轮或双指缩放");
  renderer.domElement.inert = true;
  renderer.domElement.style.pointerEvents = "none";
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 180);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const lighting = generator.fromScene(room, 0.04);
  scene.environment = lighting.texture;
  room.dispose();
  generator.dispose();
  scene.add(new THREE.HemisphereLight(0xfff7dc, 0x686d63, 1.2));
  const sun = new THREE.DirectionalLight(0xffefd1, 2.0);
  sun.position.set(5, 9, 4);
  scene.add(sun);
  const base = new URL(".", document.baseURI);
  const cache = createModelCache(MODEL_ASSETS, base, undefined, undefined, {
    onProgress(event) {
      const labels = {
        cache: "检查本地模型缓存…",
        verify: "校验资源完整性…",
        cached: "已读取本地缓存",
        store: "保存本地缓存…",
      };
      if (event.stage === "download")
        phase(
          "下载模型与内饰",
          event.loaded,
          event.total,
          `${(event.loaded / 1048576).toFixed(1)} / ${(event.total / 1048576).toFixed(1)} MB · ${Math.floor((event.loaded / event.total) * 100)}%`,
        );
      else phase(labels[event.stage]);
    },
  });
  const contents = await unpack(await cache.read(MODEL_ARCHIVE));
  phase("读取模型与材质…");
  await paint();
  const decoded = new Set();
  const totalTextures = Object.keys(contents).filter((name) => name.endsWith(".webp")).length;
  const geometry = contents["exterior.glb"];
  const loader = new GLTFLoader();
  let missingTexture = false;
  loader.manager = new THREE.LoadingManager();
  loader.manager.onError = () => {
    missingTexture = true;
  };
  const images = new THREE.TextureLoader();
  loader.manager.addHandler(/^surface\.[0-9a-f]{16}\.webp$/, {
    load(url, ready, _progress, failed) {
      const asset = new URL(url, base);
      const name = asset.pathname.split("/").pop();
      (async () => {
        if (asset.href !== new URL(name, base).href) throw Error("未知贴图地址");
        const bytes = contents[name];
        if (!bytes) throw Error("资源包缺少贴图");
        const local = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
        try {
          const texture = await images.loadAsync(local);
          decoded.add(name);
          phase(
            "解析材质贴图",
            decoded.size,
            totalTextures,
            `${decoded.size} / ${totalTextures} 张`,
          );
          ready(texture);
        } finally {
          URL.revokeObjectURL(local);
        }
      })().catch((error) => {
        missingTexture = true;
        failed(error);
      });
    },
  });
  const model = await loader.parseAsync(
    geometry.buffer.slice(geometry.byteOffset, geometry.byteOffset + geometry.byteLength),
    new URL(".", document.baseURI).href,
  );
  if (missingTexture) throw Error("材质资源缺失");
  phase("整理外观与游戏原始内饰…");
  await paint();
  const exterior = batchExterior(model.scene);
  const data = JSON.parse(new TextDecoder().decode(contents["protection-data.json"]));
  const inside = contents["interior.glb"];
  if (!inside) throw Error("缺少原始内饰模型");
  const internalModel = await new GLTFLoader().parseAsync(
    inside.buffer.slice(inside.byteOffset, inside.byteOffset + inside.byteLength),
    base.href,
  );
  const interior = batchInterior(
    internalModel.scene,
    data.parts,
    data.collision.nodes.filter((node) => data.rendering.xrayFallbackParts.includes(node.name)),
  );
  scene.add(exterior);
  const bounds = new THREE.Box3().setFromObject(exterior);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0x1a2524, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = bounds.min.y - 0.035;
  scene.add(floor);
  const grid = new THREE.GridHelper(30, 30, 0x687069, 0x3c4741);
  grid.position.y = floor.position.y + 0.005;
  grid.material.transparent = true;
  grid.material.opacity = 0.25;
  scene.add(grid);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  let renderReady = false;
  const scheduler = createRenderScheduler(() => {
    if (renderReady) renderer.render(scene, camera);
  });
  const draw = scheduler.draw;
  window.addEventListener("pagehide", scheduler.cancel);
  function reset() {
    controls.target.copy(sphere.center);
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const dist =
      (sphere.radius * 1.08) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)));
    controls.minDistance = sphere.radius * 0.35;
    controls.maxDistance = dist * 3;
    camera.position
      .copy(sphere.center)
      .addScaledVector(new THREE.Vector3(1, 0.2, 0.02).normalize(), dist);
    controls.update();
    draw();
  }
  function resize() {
    const detailed = document.querySelector("#render-quality").value === "detail";
    const budget = detailed ? 2400000 : 1000000;
    renderer.setPixelRatio(
      Math.min(
        devicePixelRatio,
        detailed ? 1.5 : 1,
        Math.sqrt(budget / Math.max(1, stage.clientWidth * stage.clientHeight)),
      ),
    );
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    camera.aspect = stage.clientWidth / stage.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  controls.addEventListener("change", draw);
  new ResizeObserver(resize).observe(stage);
  resize();
  reset();
  const analysis = attachAnalysis({
    data,
    model: exterior,
    interior,
    scene,
    camera,
    controls,
    canvas: renderer.domElement,
    draw,
  });
  phase("准备 GPU 材质…");
  await paint();
  await renderer.compileAsync(scene, camera);
  await analysis.warmup(() => renderer.compileAsync(scene, camera));
  renderReady = true;
  draw();
  document.querySelector("#render-quality").disabled = false;
  document.querySelector("#render-quality").onchange = resize;
  await paint();
  analysis.activate();
  renderer.domElement.inert = false;
  renderer.domElement.style.pointerEvents = "";
  loading.hidden = true;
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
  document.querySelector("#poster").hidden = true;
  status.textContent = "移动瞄准 / 点击发射 / 拖动旋转 / 滚轮缩放";
  renderer.domElement.addEventListener("webglcontextlost", () => {
    status.textContent = "图形上下文已断开，请刷新重试。";
    document.querySelector("#poster").hidden = false;
    turn.disabled = home.disabled = true;
  });
}
openModel().catch(() => {
  phase(
    "模型加载失败，请刷新重试",
    undefined,
    undefined,
    "已保留可用缓存；请检查网络与 WebGL 支持。",
  );
  status.textContent = "3D 加载失败，现显示官方外观图。请检查 WebGL 2 支持与网络后刷新。";
});
