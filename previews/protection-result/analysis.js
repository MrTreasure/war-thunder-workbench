import * as THREE from "three";
import { compileCollision, mirrorZ, traceContacts } from "./geometry.mjs";
import { shellPenetration } from "./ballistics.mjs";
import { analyzeKineticPath } from "./shot.mjs";

export function attachAnalysis({ data, scene, camera, canvas, draw }) {
  const nodes = compileCollision(data.collision.nodes);
  const host = document.createElement("section");
  host.className = "analysis-controls";
  host.innerHTML = `<h2>命中分析</h2><div class="analysis-inputs"><label>弹药<select id="analysis-shell"></select></label><label>射击距离（米）<input id="analysis-distance" type="number" min="10" max="2000" step="10" value="500"></label><button type="button" id="analysis-center">分析画面中心</button></div><p id="analysis-penetration"></p><output id="analysis-status" aria-live="polite">旋转模型后，点击要分析的位置。</output><div id="analysis-parts"></div><p class="analysis-note">基于本地游戏配置与原生数值分支的重建计算。下列直线路径以不发生跳弹为条件；路径穿透不等同于乘员或组件被摧毁，尚未完成整套客户端命中结果一致性验证。</p>`;
  document.querySelector(".vehicle").after(host);
  const select = host.querySelector("#analysis-shell"),
    distance = host.querySelector("#analysis-distance");
  const result = host.querySelector("#analysis-status"),
    parts = host.querySelector("#analysis-parts");
  for (const shell of data.shells) {
    const option = document.createElement("option");
    option.value = shell.id;
    option.disabled = !shell.penetrationTable.length;
    option.textContent =
      shell.id.replace("120mm_", "").toUpperCase() + (option.disabled ? " · 待接入" : "");
    select.append(option);
  }
  select.value =
    data.shells.find((shell) => shell.penetrationTable.length)?.id ?? data.shells[0].id;
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd176, depthTest: false }),
  );
  marker.renderOrder = 100;
  marker.visible = false;
  scene.add(marker);
  let lastRay = null;
  function update() {
    const shell = data.shells.find((item) => item.id === select.value),
      metres = distance.valueAsNumber;
    if (!distance.checkValidity() || !Number.isFinite(metres)) {
      result.textContent = "请输入 10～2000 米内的距离。";
      result.dataset.kind = "";
      host.querySelector("#analysis-penetration").textContent = "";
      parts.replaceChildren();
      marker.visible = false;
      draw();
      return;
    }
    const penetration = shellPenetration(shell, metres);
    host.querySelector("#analysis-penetration").textContent =
      penetration === null
        ? `${shell.id.replace("120mm_", "").toUpperCase()}：该距离的法向穿深计算尚未接入。`
        : `${metres} 米 · 法向穿深 ${penetration.toFixed(1)} mm（${shell.penetrationBasis === "native-tungsten-default-ballistics" ? "原生公式与默认弹道复现" : "原配置表"}，距离线性插值）`;
    if (!lastRay) return;
    const analysis = analyzeKineticPath({
      nodes,
      parts: data.parts,
      shell,
      rules: data.rules,
      distance: metres,
      origin: lastRay[0],
      direction: lastRay[1],
    });
    const hits = traceContacts(nodes, ...lastRay);
    parts.replaceChildren();
    const first =
      analysis.layers[0]?.contact ??
      hits.find((hit) => data.parts[hit.node] && hit.facing === "front");
    marker.visible = !!first;
    if (!first) {
      result.textContent = "未命中已对应配置的部件。";
      result.dataset.kind = "miss";
      draw();
      return;
    }
    marker.position.fromArray(mirrorZ(first.point));
    const captions = {
      stopped: "路径被阻挡",
      "path-penetrated": "路径可穿透",
      miss: "未命中",
      unsupported: "该路径暂不能完整判定",
    };
    const probability = Math.max(0, ...analysis.layers.map((layer) => layer.ricochetProbability));
    result.textContent = `${captions[analysis.status]} · 接触角 ${first.incidenceDegrees.toFixed(1)}°${probability > 0 ? ` · 存在跳弹风险，单层最高 ${(probability * 100).toFixed(1)}%` : ""}`;
    result.dataset.kind = analysis.status;
    const list = document.createElement("ol");
    for (const layer of analysis.layers) {
      const item = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = [
        ...new Set(layer.members.map((member) => data.parts[member.node]?.label ?? "部件")),
      ].join(" / ");
      const detail = document.createElement("span");
      detail.textContent = ` · ${layer.mode === "solid" ? "实体" : "薄板"} · 本层防护 ${layer.required.toFixed(1)} mm · 到达穿深 ${layer.available.toFixed(1)} mm · ${layer.penetrated ? `剩余 ${layer.remaining.toFixed(1)} mm` : "未穿透"}`;
      const source = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "部件与材质依据";
      const identity = document.createElement("p");
      identity.className = "source-id";
      identity.textContent = layer.members
        .map(
          (member) =>
            `${member.node} · ${data.parts[member.node].material.className} · 配置厚度 ${data.parts[member.node].kinetic.thickness} mm · 弹体采样命中 ${(member.coverage * 100).toFixed(0)}%`,
        )
        .join("；");
      source.append(summary, identity);
      item.append(title, detail, source);
      list.append(item);
    }
    if (analysis.status === "unsupported") {
      const note = document.createElement("p");
      note.textContent = "路径包含缺少可靠输入的部件，后续层不作击穿推断。";
      parts.append(note);
    }
    parts.append(list);
    draw();
  }
  function analyze(x, y) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    lastRay = [mirrorZ(ray.ray.origin.toArray()), mirrorZ(ray.ray.direction.toArray())];
    update();
  }
  const pointers = new Set();
  let gesture = null;
  canvas.addEventListener("pointerdown", (event) => {
    pointers.add(event.pointerId);
    gesture =
      pointers.size === 1 && event.button === 0
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : null;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (
      gesture?.id === event.pointerId &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 6
    )
      gesture = null;
  });
  canvas.addEventListener("pointercancel", (event) => {
    pointers.delete(event.pointerId);
    gesture = null;
  });
  window.addEventListener("pointerup", (event) => {
    pointers.delete(event.pointerId);
    if (gesture?.id === event.pointerId) gesture = null;
  });
  window.addEventListener("blur", () => {
    pointers.clear();
    gesture = null;
  });
  canvas.addEventListener("pointerup", (event) => {
    pointers.delete(event.pointerId);
    const start = gesture;
    gesture = null;
    if (
      start?.id !== event.pointerId ||
      Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6
    )
      return;
    const bounds = canvas.getBoundingClientRect();
    analyze(
      (2 * (event.clientX - bounds.left)) / bounds.width - 1,
      1 - (2 * (event.clientY - bounds.top)) / bounds.height,
    );
  });
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "豹 2A4。拖动旋转，滚轮或双指缩放，点击查询命中路径，Enter 分析中心。",
  );
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.repeat) {
      event.preventDefault();
      analyze(0, 0);
    }
  });
  host.querySelector("#analysis-center").onclick = () => analyze(0, 0);
  select.onchange = distance.oninput = update;
  update();
}
