import { openModelDirectory } from "./model-cache.mjs";
import { invalidateCacheWrites, withResourceLock } from "./resource-storage.mjs";
import { vehicleResourceGroups, loadedVehicleIds } from "./vehicle-resources.mjs";
const owned = name => /^(?:leopard-2a4(?:-hd)?|garage(?:-environment)?)\.[a-f0-9]{16}\.zip$/.test(name) || /^native-[a-z0-9_-]+\.[a-f0-9]{16}\.(?:bin|wasm)$/.test(name);
const prefix = name => name.replace(/\.[a-f0-9]{16}\.(?:zip|bin|wasm)$/, "");
export function createResourceManager(manifest, openDirectory = openModelDirectory) {
  const labels = new Map(Object.entries(manifest).map(([name, value]) => [prefix(name), value.label ?? prefix(name)]));
  async function list() {
    let directory;
    try { directory = await openDirectory(); } catch { return { available: false, files: [], total: 0 }; }
    const files = [];
    for await (const [name, handle] of directory.entries()) {
      if (handle.kind !== "file" || !owned(name)) continue;
      try {
        const file = await handle.getFile();
        files.push({ name, label: manifest[name]?.label ?? labels.get(prefix(name)) ?? prefix(name), size: file.size,
          modified: file.lastModified, current: Object.hasOwn(manifest, name),
          contents: manifest[name]?.contents ?? "历史版本资源包" });
      } catch (error) { if (error.name !== "NotFoundError") throw error; }
    }
    files.sort((a, b) => Number(b.current) - Number(a.current) || a.label.localeCompare(b.label) || a.name.localeCompare(b.name));
    return { available: true, files, total: files.reduce((sum, file) => sum + file.size, 0) };
  }
  async function remove(name) {
    if (!owned(name)) throw Error("不是防护分析资源缓存");
    return withResourceLock(async () => {
      invalidateCacheWrites();
      const directory = await openDirectory();
      try { await directory.removeEntry(name); } catch (error) { if (error.name !== "NotFoundError") throw error; }
    });
  }
  async function clear() {
    return withResourceLock(async () => {
      invalidateCacheWrites();
      const directory = await openDirectory();
      let removed = 0;
      for await (const [name, handle] of directory.entries()) {
        if (handle.kind !== "file" || !owned(name)) continue;
        try { await directory.removeEntry(name); removed++; }
        catch (error) { if (error.name !== "NotFoundError") throw error; }
      }
      return removed;
    });
  }
  return { list, remove, clear };
}

export function attachResourceManager(manifest, registry, selectedId, { onSelect } = {}) {
  const manager = createResourceManager(manifest);
  const details = document.createElement("details");
  details.className = "resource-manager";
  const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const boxes = icon('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9M8 5.2l8 4.6"/>');
  const chevron = icon('<path d="m7 10 5 5 5-5"/>');
  const dismiss = icon('<path d="m6 6 12 12M18 6 6 18"/>');
  details.innerHTML = `
    <summary class="resource-trigger" aria-label="载具与资源" aria-controls="resource-panel">
      <span class="resource-icon">${boxes}</span><span><span class="resource-long">载具与</span>资源</span>
      <span class="resource-chevron">${chevron}</span>
    </summary>
    <section id="resource-panel" class="resource-manager-panel" aria-labelledby="resource-panel-title">
      <div class="resource-panel-heading">
        <div><h2 id="resource-panel-title">载具与资源</h2><p>切换已加载的载具，管理本地缓存</p></div>
        <button type="button" class="resource-close" aria-label="关闭载具与资源">${dismiss}</button>
      </div>
      <div class="resource-cache-summary">
        <div><span class="resource-cache-label">本地缓存</span><strong data-bytes>—</strong></div>
        <button type="button" data-refresh>刷新列表</button>
        <p class="resource-total" role="status">正在读取缓存…</p>
      </div>
      <div class="resource-list-heading"><h3>已加载载具</h3><span data-vehicle-count></span></div>
      <label class="resource-search" hidden><span class="resource-visually-hidden">搜索已加载载具</span>
        <input type="search" data-search placeholder="搜索名称或型号" /></label>
      <div class="vehicle-resource-list"></div>
      <div class="resource-actions resource-pagination" hidden><button type="button" data-previous>上一页</button><output data-page></output><button type="button" data-next>下一页</button></div>
      <details class="resource-file-details"><summary>缓存文件明细</summary><div class="resource-list"></div></details>
      <div class="resource-panel-footer"><p class="resource-note">仅清理防护分析缓存</p><button type="button" data-clear disabled>清理全部缓存</button></div>
    </section>`;
  document.querySelector("header").append(details);
  const total = details.querySelector(".resource-total"), list = details.querySelector(".resource-list"),
    clear = details.querySelector("[data-clear]"), refresh = details.querySelector("[data-refresh]");
  const trigger = details.querySelector(".resource-trigger"), close = details.querySelector(".resource-close"),
    bytes = details.querySelector("[data-bytes]"), count = details.querySelector("[data-vehicle-count]"),
    pagination = details.querySelector(".resource-pagination");
  let busy = false, revision = 0, page = 0;
  const search = details.querySelector("[data-search]"), previous = details.querySelector("[data-previous]"), next = details.querySelector("[data-next]");
  const size = bytes => `${(bytes / 1048576).toFixed(2)} MiB`;
  async function render(message = "") {
    const token = ++revision;
    const state = await manager.list();
    if (token !== revision) return;
    list.replaceChildren();
    bytes.textContent = state.available ? size(state.total) : "不可用";
    total.textContent = state.available ? `${message}${state.files.length} 个缓存包` : "浏览器无法读取本地缓存，资源将通过网络加载。";
    refresh.disabled = busy;
    clear.disabled = busy || !state.available || !state.files.length;
    const vehicles = details.querySelector(".vehicle-resource-list");
    vehicles.replaceChildren();
    const loadedVehicles = loadedVehicleIds(registry, state.files, selectedId);
    const showSearch = loadedVehicles.size > 4;
    search.closest("label").hidden = !showSearch;
    const query = showSearch ? search.value.trim().toLowerCase() : "";
    if (!showSearch) search.value = "";
    count.textContent = `${loadedVehicles.size} 辆`;
    const groups = vehicleResourceGroups(registry, manifest, state.files)
      .filter(group => loadedVehicles.has(group.target.id) && `${group.target.name} ${group.target.id}`.toLowerCase().includes(query))
      .sort((a, b) => Number(b.target.id === selectedId) - Number(a.target.id === selectedId));
    const pages = Math.max(1, Math.ceil(groups.length / 12));
    page = Math.min(page, pages - 1);
    pagination.hidden = pages === 1;
    previous.disabled = busy || page === 0; next.disabled = busy || page + 1 >= pages;
    details.querySelector("[data-page]").textContent = `${page + 1} / ${pages}`;
    if (!groups.length) vehicles.textContent = query ? "没有匹配的载具。" : "暂无已加载的载具。";
    for (const group of groups.slice(page * 12, (page + 1) * 12)) {
      const { target } = group, current = target.id === selectedId;
      const card = document.createElement("article"); card.className = "vehicle-resource-card"; card.dataset.current = String(current);
      const thumbnail = document.createElement("img");
      thumbnail.src = `https://static.encyclopedia.warthunder.com/images/${target.id}.png`;
      thumbnail.alt = ""; thumbnail.width = 128; thumbnail.height = 72; thumbnail.loading = "lazy";
      const heading = document.createElement("h3"); heading.textContent = target.name;
      const badge = document.createElement("span"); badge.className = "vehicle-resource-badge"; badge.textContent = current ? "当前载具" : "已加载";
      const amounts = document.createElement("p"); amounts.className = "vehicle-resource-sizes";
      amounts.textContent = `高清资源 ${size(group.highBytes)}`;
      const cached = document.createElement("p"); cached.className = "vehicle-resource-cached";
      cached.textContent = state.available ? `本车缓存 ${size(group.cachedBytes)} · 共享 ${size(group.sharedBytes)}` : "本地缓存不可用";
      const actions = document.createElement("div"); actions.className = "vehicle-resource-actions";
      const select = document.createElement("button"); select.type = "button"; select.textContent = "切换载具"; select.disabled = busy;
      select.onclick = () => {
        if (onSelect) { onSelect(target.id); return; }
        const url = new URL(location.href); url.searchParams.set("vehicle", target.id); location.assign(url);
      };
      const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "清理本车"; remove.disabled = busy || !group.clearNames.length;
      remove.setAttribute("aria-label", `清理${target.name}专属缓存`);
      remove.onclick = () => mutate(async () => { for (const name of group.clearNames) await manager.remove(name); }, `${target.name}专属缓存已清理。 `);
      if (!current) actions.append(select);
      actions.append(remove); card.append(thumbnail, heading, badge, amounts, cached, actions); vehicles.append(card);
    }
    for (const file of state.files) {
      const row = document.createElement("div"); row.className = "resource-row";
      const title = document.createElement("strong"), description = document.createElement("small"), metadata = document.createElement("span"), remove = document.createElement("button");
      title.textContent = file.label; description.textContent = file.contents;
      metadata.textContent = `${size(file.size)} · ${file.current ? "当前版本" : "历史版本"}`;
      row.title = file.name;
      remove.textContent = "清理"; remove.disabled = busy;
      remove.setAttribute("aria-label", `清理${file.label}缓存`);
      remove.onclick = () => mutate(() => manager.remove(file.name), "已清理。 ");
      row.append(title, remove, description, metadata); list.append(row);
    }
    if (!state.files.length) list.textContent = state.available ? "暂无已缓存的模型资源" : "无法读取缓存文件";
  }
  async function mutate(action, message) {
    if (busy) return;
    busy = true; revision++;
    details.querySelectorAll("button:not(.resource-close)").forEach(button => { button.disabled = true; });
    total.textContent = "正在清理缓存…";
    try { await action(); busy = false; await render(message); }
    catch { busy = false; await render().catch(() => {}); total.textContent = "部分资源未能清理，请刷新列表后重试。"; }
    finally { refresh.disabled = false; }
  }
  async function reload() {
    if (busy) return;
    try { await render(); } catch { total.textContent = "读取缓存失败，请重试。"; }
  }
  details.ontoggle = () => { if (details.open) void reload(); };
  search.oninput = () => { page = 0; void reload(); };
  previous.onclick = () => { page = Math.max(0, page - 1); void reload(); };
  next.onclick = () => { page++; void reload(); };
  refresh.onclick = reload;
  clear.onclick = () => mutate(() => manager.clear(), "已清理。 ");
  function closePanel() { details.open = false; trigger.focus(); }
  close.onclick = closePanel;
  details.addEventListener("keydown", event => {
    if (event.key === "Escape" && details.open) { event.preventDefault(); closePanel(); }
  });
  document.addEventListener("pointerdown", event => { if (!details.contains(event.target)) details.open = false; });
  globalThis.addEventListener("wt-protection-cache-update", () => { if (details.open) void reload(); });
  return { refresh: () => { if (details.open) void reload(); } };
}
