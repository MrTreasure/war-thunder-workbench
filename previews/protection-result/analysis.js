import * as THREE from "three";
import { mirrorZ } from "./geometry.mjs";
import { createAnalysisVisuals } from "./analysis-visuals.js";
import { armorThicknessTicks, armorThicknessCss } from "./armor-palette.mjs";
import presentation from "../../data/protection-presentation.json";
import attackerCatalog from "../../data/protection-attackers.json";
import ammunitionLibrary from "../../data/protection-ammunition.json";
import legacyTargetStats from "../../data/protection-target-stats.json";
import reconstructionProfile from "../../data/protection-reconstruction.json";
import { analysisPanelMarkup } from "./analysis-panel.mjs";
import { summarizeDamage } from "./damage-summary.mjs";
import { ammunitionSupport, capabilityReasons, acceptsDamageSnapshot, damageCoverage, fragmentProgressText, fragmentSummaryText } from "./protection-capabilities.mjs";
import { initialAttackConditions } from "./protection-initial-conditions.mjs";
import { inspectionThickness } from "./armor-inspection.mjs";
import { penetrationReadout } from "./penetration-readout.mjs";

export function attachAnalysis({
  data,
  datasetId,
  model,
  frontalMapDisplay,
  distributionSurface,
  interior,
  scene,
  effectScene,
  camera,
  canvas,
  controls,
  draw,
  drawEffects,
  metrics,
}) {
  data = { ...data, shells: [...new Map([...data.shells, ...ammunitionLibrary.shells].map(shell => [shell.id, shell])).values()] };
  const stage = canvas.parentElement,
    host = document.createElement("aside");
  host.className = "analysis-controls";
  host.inert = true;
  host.innerHTML = analysisPanelMarkup;
  if (data.unresolvedParts?.length) {
    const note = document.createElement("p");
    note.className = "analysis-note";
    note.textContent = `${data.unresolvedParts.length} 个部件存在尚未核对的参数，相关防护保留未知，不按无防护计算。`;
    host.querySelector(".panel-body").append(note);
  }
  document.querySelector("main").append(host);
  const $ = (s) => host.querySelector(s),
    select = $("#analysis-shell"),
    distance = $("#analysis-distance"),
    slider = $("#distance-slider"),
    result = $("#analysis-status"),
    parts = $("#analysis-parts"),
    mapButton = $("#protection-map"),
    refreshMap = $("#refresh-protection-map"),
    progress = $("#map-progress"),
    viewMode = $("#view-mode"),
    mapCriterion = $("#map-criterion");
  const performancePanel = $("#performance-details"), performanceInfo = $("#performance-info");
  stage.append(performancePanel);
  const damageBox = document.createElement("details");
  damageBox.className = "persistent-damage";
  damageBox.innerHTML = '<summary>累计损伤 <small>本地重建</small></summary><p id="damage-summary" role="status">载具完好 · 尚未发射</p><button id="reset-damage">重置载具损伤</button><details><summary>与原版的差异与计算条件</summary><ul></ul></details>';
  for (const text of reconstructionProfile.differences) {
    const item = document.createElement("li"); item.textContent = text; damageBox.querySelector("ul").append(item);
  }
  $(".firing-controls").after(damageBox);
  const resetDamage = damageBox.querySelector("#reset-damage");
  resetDamage.style.cssText = "display:block;width:100%;margin-top:6px";
  $("#simulate-shot").after(resetDamage);
  $("#fragment-preview").closest("label").hidden = true;
  $("#fragment-source").closest("label").hidden = true;
  for (const note of host.querySelectorAll(".analysis-note")) {
    if (note.textContent.includes("使用原始破片分区")) note.textContent = "实射包含本地重建破片伤害；橙线显示破片路径。";
    if (note.textContent.includes("红色仅表示")) note.textContent = "内构颜色：黄为受损，红为重损，深灰为损毁／失能。火花和弹道时间为慢放示意。";
  }
  const armorLegend = document.createElement("div");
  armorLegend.hidden = true;
  armorLegend.className = "armor-thickness-legend";
  const legendTitle = document.createElement("strong");
  legendTitle.textContent = "标称装甲厚度 · 毫米";
  armorLegend.append(legendTitle);
  for (const thickness of armorThicknessTicks) {
    const swatch = document.createElement("span");
    swatch.style.borderInlineStart = `12px solid ${armorThicknessCss(thickness)}`;
    swatch.style.paddingInlineStart = "5px";
    swatch.textContent = thickness === 500 ? "500+" : String(thickness);
    armorLegend.append(swatch);
  }
  $("#view-description").after(armorLegend);
  const internalLegend = document.createElement("div");
  internalLegend.className = "internal-color-legend";
  internalLegend.hidden = true;
  for (const group of Object.values(presentation.internalGroups)) {
    const item = document.createElement("span");
    item.textContent = group.label;
    item.style.borderInlineStart = `10px solid ${group.color}`;
    internalLegend.append(item);
  }
  armorLegend.after(internalLegend);
  const targetStats = data.stats ?? legacyTargetStats;
  const stats = document.createElement("details");
  stats.className = "vehicle-stats";
  stats.open = false;
  const statsTitle = document.createElement("summary");
  statsTitle.textContent = `当前展示载具 · ${data.display.name}`;
  const statsMode = document.createElement("p");
  statsMode.className = "analysis-note";
  statsMode.textContent = targetStats.vehicleId === data.vehicleId ? targetStats.mode : `资源版本 ${data.provenance.assetVersion ?? "未知"} · 原始碰撞与内构`;
  const parameters = document.createElement("dl");
  if (targetStats.vehicleId === data.vehicleId) {
    for (const metric of targetStats.metrics) {
      const label = document.createElement("dt"), value = document.createElement("dd");
      label.textContent = metric.label;
      value.textContent = metric.value === null ? "未知" : `${metric.value} ${metric.unit}`;
      parameters.append(label, value);
    }
    const crewLabel = document.createElement("dt"), crewValue = document.createElement("dd");
    crewLabel.textContent = "乘员配置";
    crewValue.textContent = `${Object.values(data.parts).filter((part) => part.group === "crew").length} 人`;
    parameters.append(crewLabel, crewValue);
    for (const armor of targetStats.armor) {
      const label = document.createElement("dt"), value = document.createElement("dd");
      label.textContent = `${armor.label} · 前/侧/后`;
      value.textContent = `${armor.front ?? "未知"}/${armor.side ?? "未知"}/${armor.rear ?? "未知"} 毫米`;
      parameters.append(label, value);
    }
  }
  const source = document.createElement("a");
  source.href = data.display.wikiUrl;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  source.textContent = targetStats.vehicleId === data.vehicleId ? `Wiki 参数 · ${targetStats.checkedAt?.slice(0, 10) ?? "日期未知"}` : "官方载具资料";
  const armorNote = document.createElement("p");
  armorNote.className = "analysis-note";
  armorNote.textContent = "装甲栏为 Wiki 标称厚度，不代表复合装甲等效防护。";
  stats.append(statsTitle, statsMode, parameters, armorNote, source);
  $("#target-summary").append(stats);
  const reticle = document.createElement("div");
  reticle.className = "aim-reticle";
  reticle.hidden = true;
  reticle.setAttribute("aria-hidden", "true");
  stage.append(reticle);
  const tip = document.createElement("div");
  tip.className = "aim-tip";
  tip.hidden = true;
  tip.setAttribute("role", "tooltip");
  stage.append(tip);
  const componentPanel = document.createElement("section");
  componentPanel.className = "impact-report";
  componentPanel.hidden = true;
  componentPanel.setAttribute("aria-live", "polite");
  stage.append(componentPanel);
  const visuals = createAnalysisVisuals({
    data,
    model,
    frontalMapDisplay,
    distributionSurface,
    interior,
    scene,
    effectScene,
    draw,
    drawEffects,
    onPlayback(state) {
      $("#shot-time").value = String(Math.round(state.progress * 1000));
      $("#pause-shot").textContent = state.playing ? "暂停" : "播放";
      $("#shot-time-label").textContent = `慢放示意 · ${Math.round(state.progress * 100)}%`;
      const reached = new Set(state.reached.flatMap((l) => l.members.map((m) => m.node)));
      for (const row of componentPanel.querySelectorAll("[data-node]"))
        row.dataset.reached = String(reached.has(row.dataset.node));
    },
  });
  let ready = false,
    simpleReport = true,
    shotBusy = false,
    destroyed = false,
    damageEpoch = 0,
    damageShots = -1,
    resetPending = null,
    engineCapabilities = null,
    simulation = false,
    revision = 0,
    sequence = 0,
    latestHover = 0,
    latestShot = 0,
    latestPower = 0,
    shotView = null,
    lastShotRay = null,
    hoverTimer,
    hoverPoint = null,
    mapOn = false,
    mapRevision = 0,
    mapConditionKey = null,
    mapPending = false,
    mapPercent = 0,
    mapFailed = false,
    mapResult = null,
    mapBuffer = null,
    mapActive = false,
    mapSnapshot = null,
    gesture = null,
    requests = new Map();
  const pointers = new Set();
  let settleEngine;
  const whenReady = new Promise((resolve) => { settleEngine = resolve; });
  let worker;
  try {
    worker = new Worker(new URL(ANALYSIS_WORKER_FILE, document.baseURI));
  } catch {
    result.textContent = "分析线程无法启动，请刷新或更换支持 Web Worker 的浏览器。";
    settleEngine(false);
  }
  for (const shell of data.shells) {
    const option = document.createElement("option");
    option.value = shell.id;
    option.disabled = !shell.penetrationTable.length;
    option.textContent =
      shell.id.replace("120mm_", "").toUpperCase() + (option.disabled ? " · 待接入" : "");
    select.append(option);
  }
  select.value = data.shells.find((s) => s.penetrationTable.length)?.id;
  const country = document.createElement("select");
  const attacker = document.createElement("select");
  country.setAttribute("aria-label", "攻击方国家");
  attacker.setAttribute("aria-label", "攻击载具");
  for (const entry of attackerCatalog.countries) country.add(new Option(entry.name, entry.id));
  country.value = "germany";
  for (const [title, control] of [["国家", country], ["攻击载具", attacker]]) {
    const label = document.createElement("label");
    label.append(document.createTextNode(title), control);
    select.parentElement.before(label);
  }
  const shellIcon = document.createElement("img");
  shellIcon.className = "selected-shell-icon";
  shellIcon.width = shellIcon.height = 44;
  shellIcon.alt = "";
  select.before(shellIcon);
  const shellDetails = document.createElement("details");
  shellDetails.className = "shell-details";
  const shellDetailsLabel = document.createElement("summary");
  shellDetailsLabel.textContent = "弹药资料";
  const selectionNote = document.createElement("p");
  selectionNote.className = "analysis-note";
  shellDetails.append(shellDetailsLabel, selectionNote);
  select.parentElement.after(shellDetails);
  function updateSelection() {
    const shell = attackerCatalog.vehicles.find((vehicle) => vehicle.id === attacker.value)
      ?.shells.find((entry) => (entry.engineId ?? entry.id) === select.value);
    shellIcon.hidden = !shell?.imageUrl;
    if (shell?.imageUrl) shellIcon.src = shell.imageUrl;
    const support = ammunitionSupport(engineCapabilities, select.value);
    const supported = support.path.supported;
    const coverage = damageCoverage({ support });
    const computed = data.shells.find(s => s.id === shell?.engineId);
    if (computed) {
      distance.max = slider.max = String(computed.maxDistance);
      distance.value = slider.value = String(Math.min(Number(distance.value), computed.maxDistance));
    }
    selectionNote.textContent = supported
      ? `目标：${data.display.name} · ${support.damage.supported ? `${coverage.label}${coverage.detail ? `：${coverage.detail}` : ""}` : `仅路径演示，不计算 HP：${capabilityReasons(support.damage) || "损伤条件未核对"}`}`
      : `目标：${data.display.name} · 路径不可用：${capabilityReasons(support.path)}`;
    $("#ammo-support-status").textContent = !supported ? `路径不可用：${capabilityReasons(support.path)}`
      : support.damage.supported ? `${coverage.label}，可累计已计算的 HP。${coverage.detail}` : `仅路径演示，不计算 HP／击毁。${capabilityReasons(support.damage)}`;
    $("#simulate-shot").textContent = simulation ? "结束模拟发射" : support.damage.supported ? "模拟发射" : "路径演示";
    $("#analysis-center").textContent = support.damage.supported ? "向画面中心发射" : "演示画面中心路径";
    const info = [shell?.caliberMm != null ? `口径 ${shell.caliberMm} 毫米` : null,
      shell?.velocityMps != null ? `初速 ${shell.velocityMps} 米/秒` : null,
      shell?.massKg != null ? `弹重 ${shell.massKg} 千克` : null,
      ...(shell?.parameters ?? []).filter(p => /fuze|explosive|tnt/.test(p.id)).map(p => `${p.label} ${p.value}`),
      shell?.penetration?.length ? `垂直穿深：${shell.penetration.filter(p => p.mm != null).map(p => `${p.distanceM}米 ${p.mm}毫米`).join("；")}` : null].filter(Boolean);
    selectionNote.textContent += info.length ? ` · ${info.join(" · ")}` : "";
    $("#simulate-shot").disabled = !supported || resetPending !== null;
    $("#analysis-center").disabled = !supported || !simulation || resetPending !== null;
    resetDamage.disabled = !ready || resetPending !== null;
    mapButton.disabled = !supported && !mapOn;
    if (!supported) {
      simulation = false;
      host.classList.remove("simulation-active");
      $("#simulate-shot").setAttribute("aria-pressed", "false");
    }
  }
  function fillShells() {
    select.replaceChildren();
    const vehicle = attackerCatalog.vehicles.find((entry) => entry.id === attacker.value);
    for (const shell of vehicle?.shells ?? [])
      select.add(new Option(`${shell.name} · ${shell.type}`, shell.engineId ?? shell.id));
    if (![...select.options].length) select.add(new Option("暂无弹药资料", ""));
    const available = vehicle?.shells.find((shell) => shell.engineId);
    if (available) select.value = available.engineId;
    updateSelection();
  }
  function fillAttackers() {
    attacker.replaceChildren();
    for (const vehicle of attackerCatalog.vehicles.filter((entry) => entry.country === country.value))
      attacker.add(new Option(vehicle.name, vehicle.id));
    if (country.value === "germany") attacker.value = "germ_leopard_2a4";
    fillShells();
  }
  fillAttackers();
  const initialConditions = initialAttackConditions({ search: window.location.search, catalog: attackerCatalog, shells: data.shells,
    current: { attacker: attacker.value, ammo: select.value }, minDistance: Number(distance.min), maxDistance: Number(distance.max), distanceStep: Number(distance.step) });
  if (initialConditions.attacker && initialConditions.attacker !== attacker.value) {
    country.value = initialConditions.country;
    fillAttackers();
    attacker.value = initialConditions.attacker;
    fillShells();
  }
  if (initialConditions.ammo && [...select.options].some(option => option.value === initialConditions.ammo)) select.value = initialConditions.ammo;
  updateSelection();
  if (initialConditions.distance !== undefined) distance.value = slider.value = String(initialConditions.distance);
  country.onchange = () => { fillAttackers(); changed(); };
  attacker.onchange = () => { fillShells(); changed(); };
  select.addEventListener("change", updateSelection);
  viewMode.parentElement.hidden = true;
  const viewTabs = document.createElement("div");
  viewTabs.className = "vehicle-view-tabs";
  viewTabs.setAttribute("role", "tablist");
  viewTabs.setAttribute("aria-label", "载具视图");
  for (const option of viewMode.options) {
    const button = document.createElement("button");
    button.textContent = option.textContent;
    button.dataset.mode = option.value;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(option.value === viewMode.value));
    button.tabIndex = option.value === viewMode.value ? 0 : -1;
    button.onclick = () => setMode(option.value);
    button.onkeydown = (event) => {
      const tabs = [...viewTabs.children];
      const index = tabs.indexOf(button);
      const target = event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length]
        : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length]
          : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs.at(-1) : null;
      if (target) { event.preventDefault(); target.click(); target.focus(); }
    };
    viewTabs.append(button);
  }
  viewMode.parentElement.after(viewTabs);
  function conditions() {
    return { shell: select.value, distance: distance.valueAsNumber, fragments: $("#fragment-preview").checked };
  }
  function valid() {
    return distance.checkValidity() && Number.isFinite(distance.valueAsNumber)
      && ammunitionSupport(engineCapabilities, select.value).path.supported;
  }
  function setMode(mode) {
    viewMode.value = mode;
    latestHover = ++sequence;
    hideAim();
    for (const tab of viewTabs.children) {
      const selected = tab.dataset.mode === mode;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    armorLegend.hidden = mode !== "armor";
    internalLegend.hidden = mode !== "internal";
    tip.hidden = true;
    stage.classList.toggle("xray-active", mode === "internal");
    $("#view-description").textContent =
      mode === "armor"
        ? "按标称厚度着色；色带为网页近似。复合装甲不以单层厚度代表整体防护。"
        : mode === "internal"
          ? "游戏原始 X-ray 模型"
          : "原始外观模型";
    visuals.setMode(mode);
  }
  function setXray(on) {
    setMode(on ? "internal" : "exterior");
  }
  function updateMetrics() {
    if (!performancePanel.open) return;
    performanceInfo.textContent =
      `计算引擎：v${metrics.engine?.schemaVersion ?? "—"} / ${metrics.engine?.backend ?? "加载中"} / Worker\n渲染器：${metrics.renderer}\n${metrics.software ? "软件渲染 / 简化光照" : "WebGL 渲染路径"}\n效果：${metrics.shading ?? "准备中"}\n资源：${metrics.quality}\n背景：${metrics.garage ?? "准备车库中"}\n外观面数：${metrics.triangles} / 贴图：${metrics.textureEdge} px\n画布：${metrics.width} × ${metrics.height}\n计算 Worker：${metrics.workerMs.toFixed(2)} ms\n消息往返：${metrics.roundTripMs.toFixed(2)} ms\n界面更新：${metrics.uiMs.toFixed(2)} ms\n主场景提交：${metrics.baseMs.toFixed(2)} ms\n特效提交：${metrics.effectMs.toFixed(2)} ms\n主场景帧：${metrics.baseFrames} / 特效帧：${metrics.effectFrames}`;
  }
  performancePanel.ontoggle = updateMetrics;
  const mapIdle = "固定正面入射，旋转缩放仅用于观察";
  function clearMap() {
    mapRevision++;
    mapPending = mapFailed = false;
    mapPercent = 0;
    mapResult = mapBuffer = mapSnapshot = null;
    worker?.postMessage({ type: "cancel", scope: "map" });
    visuals.setMapVisible(false);
  }
  function mapSummary() {
    const snapshot = mapSnapshot ?? { distance: distance.valueAsNumber, criterion: mapCriterion.value };
    return `固定正面入射 · ${snapshot.distance} 米 · ${snapshot.criterion === "armor" ? "入口装甲路径" : "完整穿行路径（含内构）"}`;
  }
  function cameraChanged() {
    invalidate();
    if (ready && viewMode.value === "exterior" && valid()) {
      hoverPoint = [0.5, 0.5];
      hoverTimer = setTimeout(flushHover, 120);
    }
  }
  function hideAim() {
    tip.hidden = reticle.hidden = true;
    visuals.aim(null);
    visuals.hoverInternal(null);
  }
  function invalidate() {
    shotBusy = false;
    revision++;
    latestHover = ++sequence;
    clearTimeout(hoverTimer);
    hoverTimer = null;
    hoverPoint = null;
    worker?.postMessage({ type: "cancel", scope: "shot" });
    if (requests.has(latestShot)) result.textContent = "视角或条件已改变，请重新发射。";
    requests.clear();
    hideAim();
  }
  function renderPower() {
    $("#analysis-penetration").textContent = "—";
    latestPower = ++sequence;
    if (ready && worker && valid())
      worker.postMessage({ type: "power", id: latestPower, shell: select.value, distance: distance.valueAsNumber });
  }
  function updateMapStatus() {
    refreshMap.hidden = !mapOn;
    refreshMap.disabled = !mapActive || !ready || !mapConditionKey || mapPending;
    progress.textContent = !mapOn ? mapIdle : !mapConditionKey ? "请选择可计算的弹药和有效距离"
      : mapFailed ? "分析失败，请点击重新分析"
      : mapPending ? `${mapSummary()} · ${mapPercent}% · 正在计算`
      : mapResult ? `${mapSummary()} · 结果已固定` : "条件已改变，请点击重新分析";
    progress.setAttribute("aria-busy", String(mapPending));
  }
  function generateMap() {
    if (!mapOn || !mapActive || !ready || !mapConditionKey || mapPending || mapResult || mapFailed) return;
    mapSnapshot = { criterion: mapCriterion.value, shell: select.value, distance: distance.valueAsNumber };
    mapPending = true;
    updateMapStatus();
    worker.postMessage({ type: "map", revision: mapRevision, criterion: mapSnapshot.criterion, shell: mapSnapshot.shell, distance: mapSnapshot.distance });
  }
  function displayMap() {
    if (!mapOn || !mapResult || mapPending) return;
    if (!mapResult.uploaded) {
      visuals.updateMap(mapResult.texels, mapResult.frame, mapResult.surfaceTexels, mapResult.margins);
      mapResult.uploaded = true;
    }
    visuals.setMapVisible(true);
  }
  function syncMapConditions() {
    const key = valid() ? JSON.stringify([select.value, distance.valueAsNumber, mapCriterion.value]) : null;
    if (key === mapConditionKey) return;
    mapConditionKey = key;
    clearMap();
    updateMapStatus();
  }
  function request(x, y, shot = false) {
    if (shot && resetPending !== null) { result.textContent = "正在重置载具，请稍候…"; return; }
    if (shot && !simulation) return;
    if (shot && shotBusy) return;
    if (shot && ammunitionSupport(engineCapabilities, select.value).damage.supported && destroyed) { result.textContent = "载具已击毁，请先重置载具损伤。"; return; }
    const inspection = !shot && (viewMode.value !== "exterior" || !valid());
    if (!ready || (!inspection && !valid())) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
    const id = ++sequence;
    const direction = mirrorZ(ray.ray.direction.toArray());
    const origin = mirrorZ(ray.ray.origin.toArray());
    if (shot) {
      shotBusy = true;
      latestShot = id;
      $("#fragment-source").disabled = true;
    }
    else latestHover = id;
    requests.set(id, { direction, origin, x, y, sent: performance.now() });
    worker.postMessage({ type: inspection ? "inspect" : "hit", internalOnly: viewMode.value === "internal",
      id, revision, damageEpoch, shot, fixedFrontal: !shot && mapOn && viewMode.value === "exterior",
      reconstruction: shot && ammunitionSupport(engineCapabilities, select.value).damage.supported, origin, direction, ...conditions() });
    if (shot) result.textContent = "正在计算命中路径…";
  }
  function showTip(payload, request) {
    const { analysis, first } = payload;
    if (!first) {
      hideAim();
      return;
    }
    const verdict = mapCriterion.value === "path" ? payload.verdicts.path : payload.verdicts.armor;
    const bounds = stage.getBoundingClientRect(),
      x = request.x * bounds.width,
      y = request.y * bounds.height;
    reticle.hidden = payload.inspection;
    reticle.dataset.verdict = viewMode.value === "armor" ? "unknown" : verdict;
    reticle.style.left = `${x}px`;
    reticle.style.top = `${y}px`;
    tip.replaceChildren();
    const heading = document.createElement("strong");
    const armorMode = payload.inspection || viewMode.value === "armor";
    const armorPart = data.parts[first.node];
    const internalMode = payload.inspection && viewMode.value === "internal";
    visuals.hoverInternal(internalMode ? first.node : null);
    const readout = penetrationReadout(payload, data.parts, mapCriterion.value);
    heading.textContent = armorMode ? (armorPart?.label ?? "装甲部件") : readout.title;
    if (!armorMode) heading.dataset.verdict = verdict;
    tip.append(heading);
    if (!armorMode) {
      const comparison = document.createElement("div");
      const number = value => value === null ? "待核对" : `${Math.round(value)} 毫米`;
      comparison.textContent = `${payload.fixedFrontal ? "固定正面 · " : ""}装甲等效阻力 ${number(readout.armorMm)} · 炮弹穿深 ${number(readout.penetrationMm)}`;
      tip.append(comparison);
    }
    const firstLayer = analysis.layers[0],
      azimuth = (Math.atan2(-request.direction[2], -request.direction[0]) * 180) / Math.PI;
    const equivalent = payload.inspection ? first.inspectionThickness : inspectionThickness(armorPart, first,
      firstLayer?.node === first.node && firstLayer.exitContact ? [{ node: first.node, entry: first,
        traversedMetres: firstLayer.exitContact.distance - first.distance }] : []);
    const lines = internalMode ? [
      `类别：${presentation.internalGroups[armorPart?.group]?.label ?? "内部设备"}`,
      "内构查看 · 非损伤判定",
    ] : armorMode ? [
      `标称厚度：${Number.isFinite(armorPart?.kinetic?.thickness) ? `${armorPart.kinetic.thickness} 毫米` : "未知"}`,
      `等效厚度（视线）：${equivalent ? `${equivalent.millimetres.toFixed(1)} 毫米` : "无法确定"}`,
      `材料：${presentation.materials[armorPart?.material?.className] ?? "材质待核对"}`,
      `表面入射角：${first.incidenceDegrees.toFixed(1)}°`,
      ...(armorPart?.contactMode === "solid" ? ["实体装甲：实际穿行厚度随位置和方向变化"] : []),
      "当前部位的几何厚度，不含后方装甲与材质换算",
    ] : [
      `入射角：${first.incidenceDegrees.toFixed(1)}°`,
      `相对车体方位：${azimuth.toFixed(1)}°`,
      firstLayer ? `首组等效阻力：${firstLayer.required.toFixed(0)} 毫米` : "首组防护缺少完整输入",
      `判读：${mapCriterion.value === "armor" ? "首个内构前的装甲路径" : "完整路径（含内构和后部装甲）"}`,
    ];
    if (!armorMode && analysis.status === "stopped" && payload.verdicts.armor === "penetrated") {
      const stop = analysis.layers.at(-1);
      lines.push(`入口装甲已通过；后续弹体止于${data.parts[stop?.node]?.label ?? "后续部件"}`);
    }
    if (!armorMode && analysis.status === "unsupported") lines.push("后续路径存在待核对部件");
    const probability = Math.max(0, ...analysis.layers.map((l) => l.ricochetProbability));
    if (!armorMode && probability > 0) lines.push(`单层最高跳弹概率：${(probability * 100).toFixed(0)}%`);
    for (const text of lines) {
      const p = document.createElement("div");
      p.textContent = text;
      tip.append(p);
    }
    if (!armorMode && payload.internals.length) {
      const p = document.createElement("p");
      p.textContent =
        "路径相交部件：" +
        [...new Set(payload.internals.map((n) => data.parts[n].label))].join("、");
      tip.append(p);
    }
    tip.hidden = false;
    tip.style.left = `${Math.max(8, Math.min(bounds.width - tip.offsetWidth - 8, x + 26))}px`;
    tip.style.top = `${Math.max(8, Math.min(bounds.height - tip.offsetHeight - 8, y + 26))}px`;
    const panelBounds = host.getBoundingClientRect(),
      tipBounds = tip.getBoundingClientRect();
    if (
      tipBounds.bottom > panelBounds.top &&
      tipBounds.top < panelBounds.bottom &&
      tipBounds.left < panelBounds.right &&
      tipBounds.right > panelBounds.left
    ) {
      tip.style.top = `${Math.max(8, y - tip.offsetHeight - 26)}px`;
    }
    if (!payload.inspection) visuals.aim(first, request.direction, armorMode ? "unknown" : verdict);
    else visuals.aim(null);
  }
  function showShot(payload, request) {
    hideAim();
    lastShotRay = { ...request };
    const sourceSelect = $("#fragment-source");
    sourceSelect.replaceChildren();
    const autoOption = document.createElement("option");
    autoOption.value = "";
    autoOption.textContent = "首个允许产生破片的穿透层";
    sourceSelect.append(autoOption);
    for (const candidate of payload.fragments?.candidates ?? []) {
      const option = document.createElement("option");
      option.value = String(candidate.index);
      option.textContent = `第 ${candidate.index + 1} 层 · ${data.parts[candidate.node].label}`;
      sourceSelect.append(option);
    }
    sourceSelect.value = payload.fragments?.source ? String(payload.fragments.source.index) : "";
    sourceSelect.disabled = true;
    $("#replay-shot").disabled = !payload.first;
    $("#view-shot").disabled = !payload.first;
    if (payload.first) {
      const end = payload.analysis.layers.at(-1)?.contact.point ?? payload.first.point;
      shotView = {
        target: new THREE.Vector3().fromArray(mirrorZ(payload.first.point.map((v,i)=>(v+end[i])/2))),
        direction: new THREE.Vector3().fromArray(mirrorZ(request.direction)).normalize(),
      };
    }
    $(".shot-playback").hidden = !payload.first;
    const a = payload.analysis;
    result.textContent =
      a.status === "ricochet" ? "本发跳弹"
      : a.status === "path-penetrated"
        ? "计算路径可穿透"
        : a.status === "stopped"
          ? "计算路径被阻挡"
          : a.status === "miss"
            ? "未命中载具"
            : "该路径存在待核对部件";
    if (a.status === "stopped" && payload.verdicts.armor === "penetrated") {
      result.textContent = `入口装甲已通过 · 弹体止于${data.parts[a.layers.at(-1)?.node]?.label ?? "后续部件"}`;
    }
    if (payload.simulationMode === "path") result.textContent += " · 仅路径演示，未计算 HP／击毁";
    const coverage = damageCoverage({ damage: payload.damage, fragments: payload.fragments, mode: payload.damageMode });
    if (payload.damage && coverage.partial) result.textContent += ` · ${coverage.label}，不能视为完整毁伤`;
    parts.replaceChildren();
    const list = document.createElement("ol");
    for (const layer of a.layers) {
      const item = document.createElement("li"),
        name = document.createElement("strong"),
        detail = document.createElement("span");
      name.textContent = [...new Set(layer.members.map((m) => data.parts[m.node].label))].join(
        " / ",
      );
      detail.textContent = `${layer.required.toFixed(1)} mm · ${layer.penetrated ? `剩余穿深 ${layer.remaining.toFixed(1)} mm` : "未穿透"}`;
      if (data.parts[layer.node].damageResponse?.createSecondaryShatters === false)
        detail.textContent += " · 配置禁止二次破片";
      item.append(name, detail);
      list.append(item);
    }
    parts.append(list);
    if (!a.layers.length)
      parts.textContent = payload.first ? "缺少完整防护输入" : "弹道没有命中载具";
    const report = componentPanel;
    report.hidden = false;
    report.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "本次命中结果";
    const close = document.createElement("button");
    close.textContent = "×";
    close.setAttribute("aria-label", "关闭命中报告");
    close.onclick = () => {
      report.hidden = true;
    };
    report.append(close, heading);
    const modes = document.createElement("div");
    modes.className = "report-modes";
    modes.setAttribute("role", "tablist");
    modes.setAttribute("aria-label", "命中报告展示方式");
    const compact = document.createElement("div"), detailed = document.createElement("div");
    compact.className = "compact-damage-report";
    const summary = summarizeDamage(payload, data.parts);
    const fields = [["受损内构", summary.internals], ["起火", summary.fire],
      ["弹药殉爆", summary.detonation], ["乘员损伤", summary.crew], ["是否直接击毁", payload.damage && coverage.partial ? `${payload.damage.destroyed ? "已计算范围内判为击毁" : "已计算范围内未判为击毁，缺失后效未知"}（局部重建）` : summary.conclusion]];
    const descriptions = document.createElement("dl");
    for (const [label, value] of fields) {
      const term = document.createElement("dt"), description = document.createElement("dd");
      term.textContent = label; description.textContent = value;
      descriptions.append(term, description);
    }
    const basis = document.createElement("small");
    basis.textContent = payload.damage ? `${coverage.label}${coverage.detail ? ` · ${coverage.detail}` : ""}` : "仅路径演示 · 未计算 HP／击毁";
    compact.append(descriptions, basis);
    const simpleButton = document.createElement("button"), detailButton = document.createElement("button");
    for (const [button, panel, id] of [[simpleButton, compact, "simple"], [detailButton, detailed, "detail"]]) {
      button.id = `report-tab-${id}`; button.setAttribute("role", "tab");
      panel.id = `report-panel-${id}`; panel.setAttribute("role", "tabpanel");
      button.setAttribute("aria-controls", panel.id); panel.setAttribute("aria-labelledby", button.id);
    }
    simpleButton.textContent = "简化"; detailButton.textContent = "详细";
    const setReportMode = value => {
      simpleReport = value; compact.hidden = !value; detailed.hidden = value;
      simpleButton.setAttribute("aria-selected", String(value)); simpleButton.tabIndex = value ? 0 : -1;
      detailButton.setAttribute("aria-selected", String(!value)); detailButton.tabIndex = value ? -1 : 0;
    };
    simpleButton.onclick = () => setReportMode(true);
    detailButton.onclick = () => setReportMode(false);
    modes.onkeydown = event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      setReportMode(event.key === "Home" ? true : event.key === "End" ? false : !simpleReport);
      (simpleReport ? simpleButton : detailButton).focus();
    };
    modes.append(simpleButton, detailButton);
    report.append(modes, compact, detailed);
    setReportMode(simpleReport);
    const destruction = document.createElement("p");
    destruction.className = "damage-verdict";
    const damage = payload.damage;
    destruction.textContent = !damage ? "仅路径演示，未计算 HP／击毁。"
      : damage?.incomplete ? "路径资料不完整，本发未提交损伤。"
      : damage?.destroyed ? `载具击毁 · ${damage.reason === "crew-loss" ? "乘员不足" : "弹药殉爆"}（本地重建判定）`
      : a.status === "miss" ? "本发未命中载具。"
      : "载具未击毁（本地重建判定）";
    if (damage && coverage.partial && !damage.incomplete) destruction.textContent = `${damage.destroyed ? "已计算范围内判为击毁" : "已计算范围内未判为击毁，缺失后效未知"} · ${coverage.label}：${coverage.detail}`;
    detailed.append(destruction);
    const contactSummary = document.createElement("p");
    contactSummary.textContent = payload.internals.length
      ? `直接命中部件：${[...new Set(payload.internals.map((name) => data.parts[name].label))].join("、")}`
      : "本次路径未记录内部部件直接命中。";
    detailed.append(contactSummary);
    const hitNames = new Set(payload.internals);
    const fragmentNames = new Set(payload.fragments?.contacts ?? []);
    const rows = Object.entries(data.parts).filter(
      ([name, p]) => (p.internal || damage?.parts[name]?.fraction < 1) &&
        (p.group === "crew" || hitNames.has(name) || fragmentNames.has(name) || damage?.parts[name]?.fraction < 1),
    );
    for (const [name, part] of rows) {
      const row = document.createElement("div");
      row.className = "component-row";
      row.dataset.node = name;
      row.dataset.fragment = String(fragmentNames.has(name) && !hitNames.has(name));
      const hit = hitNames.has(name);
      row.dataset.hit = String(hit);
      const health = damage?.parts[name];
      const change = damage?.changes?.find(c => c.id === name);
      const status = health?.status === "incapacitated" ? "失能" : health?.status === "destroyed" ? "损毁" : health?.status === "damaged" ? "受损" : "完好";
      row.dataset.status = health?.status ?? "unknown";
      row.textContent = `${part.label}：${health ? `${status} · ${health.hp.toFixed(1)} / ${health.maxHp.toFixed(1)}` : "无可用耐久配置"}${change ? ` · 本发 −${change.hpLost.toFixed(1)}（${change.mechanisms.map(m => m === "primary" ? "弹体" : "破片").join("＋")}）` : ""}`;
      if (health) {
        const meter = document.createElement("meter"); meter.min = 0; meter.max = health.maxHp; meter.value = health.hp;
        meter.setAttribute("aria-label", `${part.label}剩余耐久`); row.append(meter);
      }
      detailed.append(row);
      if (hit || fragmentNames.has(name)) {
        const configuration = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "部件配置";
        const description = document.createElement("p");
        const response = part.damageResponse;
        description.textContent = `配置基准耐久 ${part.baseHp ?? "未知"}；动能伤害倍率 ${response?.kineticMultiplier ?? "未知"}；二次破片伤害倍率 ${response?.secondaryShatterMultiplier ?? "未知"}。扣血采用本地重建模型。`;
        configuration.append(summary, description);
        detailed.append(configuration);
      }
    }
    const note = document.createElement("p");
    note.textContent = damage ? `累计第 ${damage.shots} 发 · 乘员 ${damage.crewAlive} 人可用 · ${damage.mobility ? "动力可用" : "动力失能"} · ${damage.firepower ? "火炮可用" : "火炮失能"}。回放不会重复扣血。` : "未提交损伤。";
    detailed.append(note);
    if (payload.fragments) {
      const summary = document.createElement("p");
      summary.className = "fragment-note";
      summary.textContent = fragmentSummaryText(payload.fragments, payload.damage);
      detailed.append(summary);
    }
    if (payload.first && $("#auto-xray").checked) {
      setXray(true);
    }
    visuals.shoot(payload, request.direction);
  }
  function showDamageState(damage) {
    if (!acceptsDamageSnapshot(damage, damageEpoch, damageShots)) return;
    damageShots = damage.shots;
    destroyed = damage.destroyed;
    const coverage = damageCoverage({ damage });
    $("#damage-summary").textContent = `${coverage.partial ? `${coverage.label} · ` : ""}${destroyed ? "已击毁" : "未击毁"} · ${damage.shots} 发 · 乘员 ${damage.crewAlive} 人 · ${damage.mobility ? "动力可用" : "动力失能"} · ${damage.firepower ? "火炮可用" : "火炮失能"}`;
    visuals.damage(damage.parts);
  }
  if (worker) {
    worker.onmessage = ({ data: payload }) => {
      if (payload.type === "damage-state") {
        if (resetPending !== null) {
          if (payload.resetId !== resetPending || !Number.isInteger(payload.damageEpoch)) return;
          resetPending = null;
          damageEpoch = payload.damageEpoch;
          damageShots = -1;
          shotBusy = destroyed = false;
          simulation = valid();
          host.classList.toggle("simulation-active", simulation);
          $("#simulate-shot").setAttribute("aria-pressed", String(simulation));
          setXray(false);
          updateSelection();
          parts.textContent = "尚未发射";
          result.textContent = simulation ? "载具已恢复，点击载具或向画面中心重新发射。" : "载具已恢复，请选择可用弹药。";
        }
        if (payload.damageEpoch !== damageEpoch) return;
        showDamageState(payload.damage); return;
      }
      if (payload.type === "hit" && payload.damage && resetPending === null && payload.damageEpoch === damageEpoch) showDamageState(payload.damage);
      if (payload.type === "ready") {
        metrics.engine = payload.engine;
        engineCapabilities = { ...payload.engine, ammunition: payload.ammunition ?? payload.engine.ammunition };
        damageEpoch = payload.damageEpoch ?? 0;
        ready = true;
        updateSelection();
        syncMapConditions();
        settleEngine(true);
        renderPower();
        generateMap();
        return;
      }
      if (payload.type === "error" && payload.request === "init") {
        ready = false;
        settleEngine(false);
        result.textContent = "计算引擎初始化失败，请刷新重试。";
        progress.textContent = "引擎资料校验失败";
        return;
      }
      if (payload.type === "power") {
        if (payload.id === latestPower && payload.ammoId === select.value && payload.distanceM === distance.valueAsNumber)
          $("#analysis-penetration").textContent = payload.penetrationMm === null ? "—" : `${payload.penetrationMm.toFixed(0)} mm`;
        return;
      }
      if (payload.type === "map") {
        if (!mapPending || payload.revision !== mapRevision) return;
        const { frame } = payload;
        if (payload.row === 0) mapBuffer = new Uint8Array(frame.width * frame.height * 4);
        if (!mapBuffer) return;
        mapBuffer.set(payload.texels, payload.row * frame.width * 4);
        mapPercent = Math.round((payload.progress ?? payload.completed / frame.height) * 100);
        mapResult = { texels: mapBuffer, surfaceTexels: payload.surfaceTexels, margins: payload.margins, frame, stride: payload.stride ?? 1, uploaded: false };
        mapPending = payload.done === undefined ? payload.completed !== frame.height : !payload.done;
        if (!mapPending) displayMap();
        if (mapOn) updateMapStatus();
        return;
      }
      if (payload.type === "error" && payload.request === "map") {
        if (payload.revision !== mapRevision) return;
        mapBuffer = null;
        mapPending = false;
        mapFailed = true;
        mapResult = null;
        visuals.setMapVisible(false);
        if (mapOn) updateMapStatus();
        return;
      }
      if (payload.type === "error" && payload.request === "reset-damage") {
        if (payload.resetId !== resetPending) return;
        resetPending = null;
        updateSelection();
        result.textContent = `重置损伤失败：${payload.message || "请刷新重试"}`;
        return;
      }
      if (payload.revision !== revision) return;
      if (payload.type === "fragment-progress") {
        if (payload.id === latestShot && payload.damageEpoch === damageEpoch && requests.has(payload.id)) result.textContent = fragmentProgressText(payload);
        return;
      }
      if (payload.type === "error") {
        if (!requests.has(payload.id) || (payload.id !== latestShot && payload.id !== latestHover)) return;
        if (payload.id === latestShot) shotBusy = false;
        requests.delete(payload.id);
        result.textContent = `命中分析失败：${payload.message || "请重新选择位置"}`;
        return;
      }
      if (payload.type === "hit") {
        if (payload.shot && payload.id === latestShot) shotBusy = false;
        const meta = requests.get(payload.id);
        requests.delete(payload.id);
        if (!meta || payload.id !== (payload.shot ? latestShot : latestHover)) return;
        if (payload.fixedFrontal) {
          meta.origin = payload.request.ray.origin;
          meta.direction = payload.request.ray.direction;
        }
        metrics.workerMs = payload.computeMs ?? 0;
        metrics.roundTripMs = performance.now() - meta.sent;
        const uiStart = performance.now();
        showTip(payload, meta);
        metrics.uiMs = performance.now() - uiStart;
        updateMetrics();
        if (payload.shot) showShot(payload, meta);
      }
    };
    worker.onerror = () => {
      ready = false;
      settleEngine(false);
      clearTimeout(hoverTimer);
      hoverTimer = null;
      hoverPoint = null;
      requests.clear();
      clearMap();
      progress.textContent = "分析线程不可用";
      result.textContent = "分析线程发生错误，请刷新重试。";
    };
    worker.postMessage({ type: "init", data, datasetId });
  }
  function changed() {
    invalidate();
    visuals.clear();
    $(".shot-playback").hidden = true;
    $("#replay-shot").disabled = true;
    $("#view-shot").disabled = true;
    shotView = null;
    lastShotRay = null;
    $("#fragment-source").disabled = true;
    parts.textContent = "条件已改变，请重新发射";
    componentPanel.hidden = true;
    result.textContent = valid()
      ? simulation ? firingHint() : "查看模式：拖动旋转，悬停查看部件。"
      : !distance.checkValidity() ? "请输入 10～2000 米内的距离。" : "所选攻击弹药尚未接入计算。";
    renderPower();
    syncMapConditions();
  }
  $("#fragment-source").onchange = () => {
    if (!lastShotRay || !ready || !valid()) return;
    const id = ++sequence;
    latestShot = id;
    const meta = { ...lastShotRay, sent: performance.now() };
    requests.set(id, meta);
    const selected = $("#fragment-source").value;
    worker.postMessage({ type: "hit", id, revision, shot: true, previewOnly: true,
      origin: meta.origin, direction: meta.direction, ...conditions(),
      fragmentSourceIndex: selected === "" ? null : Number(selected) });
    result.textContent = "正在重新计算所选穿透层的破片范围…";
  };
  $("#fragment-preview").onchange = changed;
  select.onchange = changed;
  distance.oninput = () => {
    if (valid()) slider.value = distance.value;
    changed();
  };
  slider.oninput = () => {
    distance.value = slider.value;
    changed();
  };
  mapButton.onclick = () => {
    mapOn = !mapOn;
    mapButton.setAttribute("aria-pressed", String(mapOn));
    host.classList.toggle("map-open", mapOn);
    if (mapOn) {
      setMode("exterior");
      if (mapFailed) clearMap();
      displayMap();
      generateMap();
    } else {
      visuals.setMapVisible(false);
      mapButton.disabled = !ammunitionSupport(engineCapabilities, select.value).path.supported;
    }
    updateMapStatus();
  };
  refreshMap.onclick = () => { if (!mapOn) return; clearMap(); generateMap(); };
  mapCriterion.onchange = () => { invalidate(); syncMapConditions(); };
  $("#show-blocked-map").onchange = () => visuals.setBlockedVisible($("#show-blocked-map").checked);
  viewMode.onchange = () => setMode(viewMode.value);
  $("#view-shot").onclick = () => {
    if (!shotView) return;
    const { target, direction } = shotView;
    const length = camera.position.distanceTo(controls.target);
    const up = Math.abs(direction.y) > 0.9 ? new THREE.Vector3(1,0,0) : new THREE.Vector3(0,1,0);
    const side = new THREE.Vector3().crossVectors(direction, up).normalize();
    const offset = side.addScaledVector(direction, -0.3).addScaledVector(up, 0.3).normalize();
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(offset, length);
    controls.update();
    draw();
    drawEffects();
  };
  $("#pause-shot").onclick = () => visuals.togglePlayback();
  $("#shot-time").oninput = () => visuals.seek($("#shot-time").valueAsNumber / 1000);
  $("#replay-shot").onclick = () => visuals.replay();
  $("#clear-shot").onclick = () => {
    invalidate();
    visuals.clear();
    $(".shot-playback").hidden = true;
    setXray(false);
    $("#replay-shot").disabled = true;
    $("#view-shot").disabled = true;
    shotView = null;
    lastShotRay = null;
    $("#fragment-source").disabled = true;
    parts.textContent = "尚未发射";
    componentPanel.hidden = true;
    result.textContent = "移动指针瞄准，点击发射。";
  };
  $("#reset-damage").onclick = () => {
    if (!ready || !worker || resetPending !== null) return;
    invalidate(); visuals.clear();
    componentPanel.hidden = true; lastShotRay = null; shotView = null;
    $(".shot-playback").hidden = true;
    $("#replay-shot").disabled = $("#view-shot").disabled = true;
    resetPending = ++sequence;
    updateSelection();
    worker.postMessage({ type: "reset-damage", resetId: resetPending });
    result.textContent = "正在重置载具，请稍候…";
  };
  function firingHint() {
    return ammunitionSupport(engineCapabilities, select.value).damage.supported ? "模拟发射：点击载具开炮，拖动旋转。" : "路径演示：点击载具查看条件路径，不计算 HP／击毁。";
  }
  $("#simulate-shot").onclick = () => {
    simulation = !simulation;
    $("#simulate-shot").setAttribute("aria-pressed", String(simulation));
    host.classList.toggle("simulation-active", simulation);
    if (simulation && narrowScreen.matches) setPanelCollapsed(true);
    $("#analysis-center").disabled = !simulation;
    updateSelection();
    invalidate();
    result.textContent = simulation ? firingHint() : "查看模式：拖动旋转，悬停查看部件。";
  };
  $("#analysis-center").onclick = () => request(0.5, 0.5, true);
  const narrowScreen = matchMedia("(max-width: 800px)");
  const desktopFold = $("#panel-fold"), mobileFold = $(".mobile-panel-fold");
  const mapArea = $(".protection-map-controls");
  const mapFeedback = $(".map-feedback"), dockActions = $(".mobile-dock-controls");
  const drawer = $(".panel-body");
  function setPanelCollapsed(collapsed) {
    if (collapsed && drawer.contains(document.activeElement)) {
      (narrowScreen.matches ? mobileFold : desktopFold).focus();
    }
    host.classList.toggle("collapsed", collapsed);
    for (const button of [desktopFold, mobileFold]) button.setAttribute("aria-expanded", String(!collapsed));
    desktopFold.textContent = collapsed ? "+" : "−";
    desktopFold.setAttribute("aria-label", collapsed ? "展开分析面板" : "折叠分析面板");
    mobileFold.textContent = collapsed ? "条件" : "收起";
  }
  function positionPanel() {
    mapButton.textContent = narrowScreen.matches ? "分布图" : "防御分布图";
    if (narrowScreen.matches) {
      mobileFold.before(viewTabs, mapButton);
      dockActions.before(mapFeedback);
      setPanelCollapsed(true);
    } else {
      viewMode.parentElement.after(viewTabs);
      mapArea.append(mapButton, mapFeedback);
      setPanelCollapsed(false);
    }
  }
  for (const button of [desktopFold, mobileFold]) button.onclick = () => setPanelCollapsed(!host.classList.contains("collapsed"));
  positionPanel();
  narrowScreen.addEventListener("change", positionPanel);
  controls.addEventListener("change", cameraChanged);
  function position(e) {
    const b = canvas.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  }
  canvas.addEventListener("pointerdown", (e) => {
    pointers.add(e.pointerId);
    gesture =
      pointers.size === 1 && e.button === 0
        ? { id: e.pointerId, x: e.clientX, y: e.clientY }
        : null;
    clearTimeout(hoverTimer);
    hoverTimer = null;
    hoverPoint = null;
  });
  function flushHover() {
    hoverTimer = null;
    if (!hoverPoint || !ready) return;
    if (requests.has(latestHover)) {
      hoverTimer = setTimeout(flushHover, 20);
      return;
    }
    const point = hoverPoint;
    hoverPoint = null;
    request(...point);
  }
  canvas.addEventListener("pointermove", (e) => {
    if (gesture && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 6) gesture = null;
    if (pointers.size) return;
    const [x, y] = position(e);
    hoverPoint = [x, y];
    reticle.style.left = `${x * stage.clientWidth}px`;
    reticle.style.top = `${y * stage.clientHeight}px`;
    if (!hoverTimer) hoverTimer = setTimeout(flushHover, 40);
  });
  canvas.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    const down = gesture;
    gesture = null;
    if (down?.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 6)
      request(...position(e), simulation);
  });
  canvas.addEventListener("pointercancel", (e) => {
    pointers.delete(e.pointerId);
    gesture = null;
  });
  canvas.addEventListener("pointerleave", () => {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    hoverPoint = null;
    latestHover = ++sequence;
    hideAim();
  });
  window.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    gesture = null;
  });
  window.addEventListener("blur", () => {
    pointers.clear();
    gesture = null;
    clearTimeout(hoverTimer);
    hoverTimer = null;
    hoverPoint = null;
    hideAim();
  });
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "拖动旋转载具，悬停查看部件；开启模拟发射后点击或按 Enter 发射。");
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.repeat) {
      e.preventDefault();
      request(0.5, 0.5, true);
    }
  });
  const resizeObserver = new ResizeObserver(cameraChanged);
  resizeObserver.observe(stage);
  window.addEventListener("pagehide", () => {
    worker?.terminate();
    narrowScreen.removeEventListener("change", positionPanel);
    resizeObserver.disconnect();
    visuals.disposeMap();
    settleEngine(false);
    visuals.clear();
    $(".shot-playback").hidden = true;
  });
  renderPower();
  return {
    renderState: () => ({ mode: viewMode.value, map: mapOn && !mapPending && Boolean(mapResult) && viewMode.value === "exterior" }),
    whenReady,
    activate() {
      host.inert = false;
      mapActive = true;
      syncMapConditions();
      generateMap();
    },
    async warmup(render, renderEffects) {
      for (const mode of ["armor", "internal", "exterior"]) {
        visuals.setMode(mode);
        await render();
      }
      await visuals.warmEffects(renderEffects);
    },
  };
}
