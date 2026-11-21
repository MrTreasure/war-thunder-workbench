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
  details.innerHTML = '<summary aria-label="载具与资源"><span class="resource-long">载具与</span>资源</summary><section class="resource-manager-panel" aria-label="载具切换与资源管理"><h2>载具与资源</h2><p class="resource-total" role="status">读取缓存中…</p><label>搜索载具 <input type="search" data-search placeholder="名称或型号" /></label><div class="vehicle-resource-list"></div><div class="resource-actions"><button type="button" data-previous>上一页</button><output data-page></output><button type="button" data-next>下一页</button></div><details class="resource-file-details"><summary>缓存文件明细</summary><div class="resource-list"></div></details><div class="resource-actions"><button type="button" data-refresh>刷新</button><button type="button" data-clear>清理全部缓存</button></div><p class="resource-note">下载大小包含该画质所需的原始模型与贴图。共享资源只需下载一次；清理本车保留共享资源及车库。全部清理只影响防护分析缓存。</p></section>';
  document.querySelector("header").append(details);
  const total = details.querySelector(".resource-total"), list = details.querySelector(".resource-list"),
    clear = details.querySelector("[data-clear]"), refresh = details.querySelector("[data-refresh]");
  let busy = false, revision = 0, page = 0;
  const search = details.querySelector("[data-search]"), previous = details.querySelector("[data-previous]"), next = details.querySelector("[data-next]");
  const size = bytes => `${(bytes / 1048576).toFixed(2)} MiB`;
  async function render(message = "") {
    const token = ++revision;
    const state = await manager.list();
    if (token !== revision) return;
    list.replaceChildren();
    total.textContent = !state.available ? "此浏览器无法访问 OPFS，本页使用网络加载。"
      : `${message}${state.files.length} 个缓存包 · ${size(state.total)}`;
    clear.disabled = busy || !state.available || !state.files.length;
    const vehicles = details.querySelector(".vehicle-resource-list");
    vehicles.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const loadedVehicles = loadedVehicleIds(registry, state.files, selectedId);
    const groups = vehicleResourceGroups(registry, manifest, state.files).filter(group => loadedVehicles.has(group.target.id)).filter(group => `${group.target.name} ${group.target.id}`.toLowerCase().includes(query));
    const pages = Math.max(1, Math.ceil(groups.length / 12));
    page = Math.min(page, pages - 1);
    previous.disabled = busy || page === 0; next.disabled = busy || page + 1 >= pages;
    details.querySelector("[data-page]").textContent = `${page + 1} / ${pages} · ${groups.length} 辆`;
    for (const group of groups.slice(page * 12, (page + 1) * 12)) {
      const { target } = group, current = target.id === selectedId;
      const card = document.createElement("article"); card.className = "vehicle-resource-card"; card.dataset.current = String(current);
      const thumbnail = document.createElement("img");
      thumbnail.src = `https://static.encyclopedia.warthunder.com/images/${target.id}.png`;
      thumbnail.alt = target.name; thumbnail.width = 128; thumbnail.height = 72; thumbnail.loading = "lazy";
      const heading = document.createElement("h3"); heading.textContent = target.name;
      const badge = document.createElement("span"); badge.className = "vehicle-resource-badge"; badge.textContent = current ? "当前载具" : "已加载";
      const amounts = document.createElement("p"); amounts.className = "vehicle-resource-sizes";
      amounts.textContent = `高清资源 ${size(group.highBytes)}`;
      const cached = document.createElement("p"); cached.className = "vehicle-resource-cached";
      cached.textContent = state.available ? `本车缓存 ${size(group.cachedBytes)} · 共享 ${size(group.sharedBytes)}` : "本地缓存不可用";
      const actions = document.createElement("div"); actions.className = "vehicle-resource-actions";
      const select = document.createElement("button"); select.type = "button"; select.textContent = current ? "正在展示" : "切换载具"; select.disabled = current || busy;
      select.onclick = () => {
        if (onSelect) { onSelect(target.id); return; }
        const url = new URL(location.href); url.searchParams.set("vehicle", target.id); location.assign(url);
      };
      const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "清理本车"; remove.disabled = busy || !group.clearNames.length;
      remove.setAttribute("aria-label", `清理${target.name}专属缓存`);
      remove.onclick = () => mutate(async () => { for (const name of group.clearNames) await manager.remove(name); }, `${target.name}专属缓存已清理。 `);
      actions.append(select, remove); card.append(thumbnail, heading, badge, amounts, cached, actions); vehicles.append(card);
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
    if (state.available && !state.files.length) list.textContent = "暂无已缓存的模型资源";
  }
  async function mutate(action, message) {
    if (busy) return;
    busy = true; revision++;
    details.querySelectorAll("button").forEach(button => { button.disabled = true; });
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
  details.addEventListener("keydown", event => {
    if (event.key === "Escape") { details.open = false; details.querySelector("summary").focus(); }
  });
  document.addEventListener("pointerdown", event => { if (!details.contains(event.target)) details.open = false; });
  globalThis.addEventListener("wt-protection-cache-update", () => { if (details.open) void reload(); });
  return { refresh: () => { if (details.open) void reload(); } };
}
