import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { unzipSync } from "three/addons/libs/fflate.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createModelCache } from "./model-cache.mjs";
import { enableImpact } from "./impact.js";
import { attachAnalysis } from "./analysis.js";

const stage = document.querySelector("#stage");
const status = document.querySelector("#model-status");
async function openModel() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.setAttribute("aria-label", "豹 2A4 三维外观，可拖动旋转，滚轮或双指缩放");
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
  const cache = createModelCache(MODEL_ASSETS, base);
  const contents = unzipSync(new Uint8Array(await cache.read(MODEL_ARCHIVE)));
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
          ready(await images.loadAsync(local));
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
  scene.add(model.scene);
  const bounds = new THREE.Box3().setFromObject(model.scene);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const draw = () => renderer.render(scene, camera);
  function reset() {
    controls.target.copy(sphere.center);
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const dist =
      (sphere.radius * 1.08) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)));
    controls.minDistance = sphere.radius * 0.35;
    controls.maxDistance = dist * 3;
    camera.position
      .copy(sphere.center)
      .addScaledVector(new THREE.Vector3(1, 0.48, 1.15).normalize(), dist);
    controls.update();
    draw();
  }
  function resize() {
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    camera.aspect = stage.clientWidth / stage.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  controls.addEventListener("change", draw);
  new ResizeObserver(resize).observe(stage);
  resize();
  reset();
  if (contents["protection-data.json"]) {
    const data = JSON.parse(new TextDecoder().decode(contents["protection-data.json"]));
    attachAnalysis({ data, scene, camera, canvas: renderer.domElement, draw });
  } else
    enableImpact({
      scene,
      camera,
      target: model.scene,
      canvas: renderer.domElement,
      draw,
      radius: sphere.radius,
    });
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
  const { local, fetched, stored } = cache.stats;
  const cacheLabel = !fetched
    ? `全部 ${local} 项来自本地缓存`
    : `本地命中 ${local} 项，新缓存 ${stored} 项${stored < fetched ? "（部分资源仅本次使用）" : ""}`;
  status.textContent = `点击分析 / 拖动旋转 / 双指缩放 · ${cacheLabel}`;
  renderer.domElement.addEventListener("webglcontextlost", () => {
    status.textContent = "图形上下文已断开，请刷新重试。";
    document.querySelector("#poster").hidden = false;
    turn.disabled = home.disabled = true;
  });
}
openModel().catch(() => {
  status.textContent = "3D 加载失败，现显示官方外观图。请检查 WebGL 2 支持与网络后刷新。";
});
