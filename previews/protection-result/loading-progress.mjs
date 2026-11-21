const stages = ["权限验证", "资源读取", "模型解码", "场景整理", "GPU 材质", "计算引擎", "车库背景"];
const mib = bytes => `${(bytes / 1048576).toFixed(1)} MiB`;
export function createLoadingProgress(manifest, names, now = () => performance.now()) {
  const files = new Map([...new Set(names)].filter(name => manifest[name]).map(name => [name, { size: manifest[name].size, loaded: 0, state: "waiting", network: 0 }]));
  const completed = new Set(), samples = [];
  let transferred = 0, current = "权限验证", warning = "", cacheUnavailable = false;
  function event(e) {
    const file = files.get(e.name);
    if (!file) return;
    if (e.stage === "download") {
      const loaded = Math.min(file.size, e.loaded);
      transferred += Math.max(0, loaded - file.network); file.network = loaded;
      samples.push({ at: now(), bytes: transferred });
    }
    if (e.stage === "storage-unavailable" || e.stage === "store-failed") cacheUnavailable = true;
    file.loaded = Math.max(file.loaded, Math.min(file.size, e.loaded ?? 0));
    file.state = e.stage;
  }
  function skip(names) {
    for (const name of names) {
      const file = files.get(name);
      if (file && !["ready", "cached"].includes(file.state)) { file.state = "skipped"; file.loaded = file.size; }
    }
  }
  function snapshot() {
    const at = now();
    while (samples.length > 1 && samples[1].at < at - 2500) samples.shift();
    const first = samples[0];
    const speed = first && at - first.at > 100 && at - samples.at(-1).at <= 2500 ? (transferred - first.bytes) / ((at - first.at) / 1000) : 0;
    const all = [...files.values()], total = all.reduce((sum, f) => sum + f.size, 0);
    const ready = all.filter(f => ["ready", "cached", "skipped"].includes(f.state)).length;
    const loaded = all.reduce((sum, f) => sum + (["ready", "cached", "skipped"].includes(f.state) ? f.size : f.loaded), 0);
    const fraction = total ? loaded / total : 0;
    if (ready === all.length) completed.add(1);
    const tasks = completed.size + (completed.has(1) ? 0 : Math.min(fraction, .99));
    const active = [...files].filter(([, f]) => ["download", "verify", "store"].includes(f.state));
    return { percent: Math.min(100, Math.floor(tasks / stages.length * 100)), resourcePercent: Math.floor(fraction * 100), ready, count: all.length, total, loaded, transferred, speed,
      cached: all.filter(f => f.state === "cached").length, skipped: all.filter(f => f.state === "skipped").length,
      active: active.map(([name]) => manifest[name].label ?? name), current, warning, cacheUnavailable,
      stages: stages.map((name, i) => `${completed.has(i) ? "✓" : "○"} ${name}`), complete: completed.size === stages.length };
  }
  return { event, skip, snapshot, phase: text => { current = text; warning = ""; }, done: index => { completed.add(index); }, fail: text => { warning = text; } };
}
export function attachLoadingProgress(manifest, names) {
  const model = createLoadingProgress(manifest, names);
  const panel = document.createElement("section"); panel.className = "asset-load-progress"; panel.setAttribute("aria-label", "资源加载进度");
  panel.innerHTML = '<strong data-title></strong><progress max="100"></progress><p data-stage></p><p data-bytes></p><p data-speed></p><small data-steps></small><small data-note></small>';
  document.querySelector("#stage").append(panel);
  const element = name => panel.querySelector(`[data-${name}]`);
  let finished = false;
  const render = () => {
    const s = model.snapshot();
    element("title").textContent = `整体任务进度 ${s.percent}% · 资源就绪 ${s.ready} / ${s.count}`;
    panel.querySelector("progress").value = s.percent;
    const meter = document.querySelector("#loading-meter"); meter.max = 100;
    if (s.percent || s.warning) meter.value = s.percent;
    else meter.removeAttribute("value");
    element("stage").textContent = s.warning || s.current;
    element("bytes").textContent = `资源进度 ${s.resourcePercent}% · ${mib(s.loaded)} / ${mib(s.total)}（含缓存与跳过）`;
    element("speed").textContent = `已下载 ${mib(s.transferred)} · ${s.speed > 1024 ? mib(s.speed) + "/s" : "0 MiB/s"} · 缓存 ${s.cached} 项${s.skipped ? ` · 免下载 ${s.skipped} 项` : ""}`;
    element("steps").textContent = s.stages.join(" → ");
    element("note").textContent = s.cacheUnavailable ? "本地缓存不可用或空间不足，后续访问可能重新下载。" : s.active.length ? `${s.active.length} 项正在处理 · ${s.active.slice(0, 2).join(" / ")}` : "整体百分比按完成环节统计；GPU 编译等环节不估算耗时。";
    if (s.complete && !finished) { finished = true; clearInterval(timer); setTimeout(() => panel.remove(), 2500); }
  };
  let timer = setInterval(render, 200); render();
  window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
  return { ...model, phase: text => { model.phase(text); if (!timer) timer = setInterval(render, 200); }, event: e => model.event(e), fail: text => { model.fail(text); render(); clearInterval(timer); timer = null; } };
}
