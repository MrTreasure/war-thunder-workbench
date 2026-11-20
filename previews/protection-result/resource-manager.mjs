import { openModelDirectory } from "./model-cache.mjs";
import { invalidateCacheWrites, withResourceLock } from "./resource-storage.mjs";
const owned = name => /^(?:leopard-2a4(?:-hd)?|garage)\.[a-f0-9]{16}\.zip$/.test(name) || /^native-[a-z0-9_-]+\.[a-f0-9]{16}\.(?:bin|wasm)$/.test(name);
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

export function attachResourceManager(manifest) {
  const manager = createResourceManager(manifest);
  const details = document.createElement("details");
  details.className = "resource-manager";
  details.innerHTML = '<summary>资源管理</summary><section class="resource-manager-panel" aria-label="OPFS 资源缓存"><h2>本地资源 · OPFS</h2><p class="resource-total" role="status">读取缓存中…</p><div class="resource-list"></div><div class="resource-actions"><button type="button" data-refresh>刷新列表</button><button type="button" data-clear>清理全部资源</button></div><p class="resource-note">只管理防护分析资源：官方原始模型、分段贴图、WASM、解析缓存及车库。清理后当前场景仍可使用，下次加载时重新缓存。</p></section>';
  document.querySelector("header h1").after(details);
  const total = details.querySelector(".resource-total"), list = details.querySelector(".resource-list"),
    clear = details.querySelector("[data-clear]"), refresh = details.querySelector("[data-refresh]");
  let busy = false, revision = 0;
  const size = bytes => `${(bytes / 1048576).toFixed(2)} MiB`;
  async function render(message = "") {
    const token = ++revision;
    const state = await manager.list();
    if (token !== revision) return;
    list.replaceChildren();
    total.textContent = !state.available ? "此浏览器无法访问 OPFS，本页使用网络加载。"
      : `${message}${state.files.length} 个缓存包 · ${size(state.total)}`;
    clear.disabled = busy || !state.available || !state.files.length;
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
  refresh.onclick = reload;
  clear.onclick = () => mutate(() => manager.clear(), "已清理。 ");
  details.addEventListener("keydown", event => {
    if (event.key === "Escape") { details.open = false; details.querySelector("summary").focus(); }
  });
  document.addEventListener("pointerdown", event => { if (!details.contains(event.target)) details.open = false; });
  globalThis.addEventListener("wt-protection-cache-update", () => { if (details.open) void reload(); });
  return { refresh: () => { if (details.open) void reload(); } };
}
