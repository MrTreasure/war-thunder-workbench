import settings from "../../src/config/player-stats.json";
import site from "../../data/protection-site.json";
import { createModelCache } from "./model-cache.mjs";

const preview = PROTECTION_API_PREFIX === site.previewApiPrefix;
const storageScope = preview ? "preview:" : "";
let accountToken = "", accountID = "";
function accountHeaders() {
  let device = "";
  try { device = localStorage.getItem("wt-stats-device-v1") || ""; } catch {}
  return { "Content-Type": "application/json", Accept: "application/json", "X-WT-Device": device };
}
async function resumeAccount() {
  if (!accountToken) {
    const response = await fetch(`${settings.apiBaseUrl}/auth/resume`, { method: "POST", credentials: "include",
      headers: accountHeaders(), body: "{}", signal: AbortSignal.timeout(15000) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.token) throw Error("请先登录研发工作台，再进入击毁分析。");
    accountToken = result.token;
  }
  const sessionPath = preview ? "gold-preview/session" : "session";
  const sessionResponse = await fetch(`${settings.apiBaseUrl}/${sessionPath}`, { headers: { Authorization: `Bearer ${accountToken}`, Accept: "application/json" }, credentials: "omit", signal: AbortSignal.timeout(15000) });
  const session = await sessionResponse.json().catch(() => null);
  if (!sessionResponse.ok || !session?.user?.id) throw Error("请先登录研发工作台，再进入击毁分析。");
  accountID = session.user.id;
}
async function interactiveLogin() {
  const popup = window.open("about:blank", "wt-account-login", "width=500,height=680");
  if (!popup) throw Error("请允许登录弹窗，或返回工作台登录。");
  const b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64(crypto.getRandomValues(new Uint8Array(24)));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const auth = async (path, body) => {
    const response = await fetch(`${settings.apiBaseUrl}/auth/${path}`, { method: "POST", credentials: "include", headers: accountHeaders(), body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw Error(result?.message || "登录失败，请重试。");
    return result;
  };
  try {
    await new Promise((resolve, reject) => {
      let exchanged = false;
      const timer = setInterval(() => { if (popup.closed && !exchanged) { cleanup(); reject(Error("登录已取消。")); } }, 1000);
      const timeout = setTimeout(() => { cleanup(); reject(Error("登录请求已过期，请重试。")); }, 600000);
      function cleanup() { clearInterval(timer); clearTimeout(timeout); window.removeEventListener("message", receive); }
      async function receive(event) {
        if (exchanged || event.source !== popup || event.origin !== new URL(settings.apiBaseUrl).origin || event.data?.type !== "wt-login-code" || event.data.state !== state || typeof event.data.code !== "string") return;
        exchanged = true; cleanup();
        try { const result = await auth("exchange", { code: event.data.code, verifier }); accountToken = result.token; await resumeAccount(); resolve(); }
        catch (error) { accountToken = ""; reject(error); }
      }
      window.addEventListener("message", receive);
      void auth("start", { challenge, state }).then(result => {
        const url = new URL(result.authorizeUrl);
        if (url.origin !== new URL(settings.apiBaseUrl).origin) throw Error("登录地址无效。");
        popup.location.replace(url.href);
      }).catch(error => { cleanup(); reject(error); });
    });
  } finally { popup.close(); }
}
let permissionLocked = false;
function lockAnalysis(message) {
  if (permissionLocked) return;
  permissionLocked = true;
  const dialog = document.createElement("dialog"); dialog.className = "analysis-permission-lock";
  const title = document.createElement("h2"); title.textContent = "请重新验证分析权限";
  const text = document.createElement("p"); text.textContent = message;
  const button = document.createElement("button"); button.type = "button"; button.textContent = "重新验证并进入"; button.onclick = () => location.reload();
  dialog.append(title, text, button); dialog.oncancel = event => event.preventDefault(); document.body.append(dialog); dialog.showModal();
}
async function permissionRequest(path, body) {
  const response = await fetch(`${settings.apiBaseUrl}/${PROTECTION_API_PREFIX}/${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "omit",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${accountToken}` },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) { const error = Error(result?.message || "无法验证分析权限，请返回弱点页重试。"); error.code = result?.code; throw error; }
  return result;
}
async function unlockVehicle(vehicleId) {
  const storage = `wt-protection-native-entry-v1:${storageScope}${accountID}:${vehicleId}`;
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem(storage) || "null"); } catch {}
  if (!pending || !/^[a-f0-9]{64}$/.test(pending.entryKey) || !/^[a-zA-Z0-9_-]{16,100}$/.test(pending.requestId)) pending = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const quote = await permissionRequest(`quote?vehicle=${encodeURIComponent(vehicleId)}`);
    if (quote.vehicleId !== vehicleId || ![0, 5].includes(quote.cost)) throw Error("载具权限信息不正确。");
    if (!pending && quote.cost > 0 && (!quote.credits.enabled || (quote.credits.total !== null && quote.credits.remaining < quote.cost)))
      throw Error("可用红票不足，请返回工作台获取更多红票。");
    pending ??= { requestId: crypto.randomUUID(), entryKey: [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, "0")).join("") };
    try { sessionStorage.setItem(storage, JSON.stringify(pending)); } catch {}
    try {
      const result = await permissionRequest("entries", { ...pending, vehicleId, expectedCost: quote.cost });
      if (result.vehicleId !== vehicleId) throw Error("载具授权不匹配。");
      return { key: pending.entryKey, storage };
    } catch (error) {
      if (["ANALYSIS_PRICE_CHANGED", "ANALYSIS_REQUEST_EXPIRED"].includes(error.code)) {
        pending = null; try { sessionStorage.removeItem(storage); } catch {}
        if (attempt === 0) continue;
      }
      throw error;
    }
  }
}
export async function authorizeProtection(vehicleId, status, target, manifest, onProgress = () => {}) {
  status.textContent = "正在检查登录状态…";
  try { await resumeAccount(); }
  catch {
    status.textContent = "登录后才能进入击毁分析。超过当日免费解锁的载具数后，解锁额外载具需消耗红票；已解锁载具当天可反复测试。";
    const button = document.createElement("button"); button.type = "button"; button.textContent = "登录并进入分析";
    document.querySelector("#model-loading").append(button);
    await new Promise(resolve => { button.onclick = async () => {
      button.disabled = true;
      try { await interactiveLogin(); button.remove(); resolve(); }
      catch (error) { status.textContent = error.message; button.disabled = false; }
    }; });
  }
  const fragment = new URLSearchParams(location.hash.slice(1));
  const storageKey = `wt-protection-access-v1:${storageScope}${vehicleId}`;
  let key = fragment.get("entry");
  if (key && /^[a-f0-9]{64}$/.test(key)) {
    try { sessionStorage.setItem(storageKey, key); } catch {}
    history.replaceState(history.state, "", location.pathname + location.search);
  } else {
    try { key = sessionStorage.getItem(storageKey); } catch {}
  }
  let pendingStorage;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) {
    const unlocked = await unlockVehicle(vehicleId); key = unlocked.key; pendingStorage = unlocked.storage;
  }
  status.textContent = "正在验证今日载具权限…";
  let result;
  try { result = await permissionRequest("access", { entryKey: key }); }
  catch (error) {
    if (!["ANALYSIS_ACCESS_EXPIRED", "ANALYSIS_ACCESS_REQUIRED", "ANALYSIS_ACCESS_INVALID"].includes(error.code)) throw error;
    const unlocked = await unlockVehicle(vehicleId); key = unlocked.key; pendingStorage = unlocked.storage;
    result = await permissionRequest("access", { entryKey: key });
  }
  try { sessionStorage.setItem(storageKey, key); if (pendingStorage) sessionStorage.removeItem(pendingStorage); } catch {}
  const badge = document.createElement("span"); badge.className = "analysis-account"; badge.textContent = "已登录 · 此车今日无限次测试";
  document.querySelector("header").append(badge);
  // Revalidate when this tab becomes visible after a logout or day change.
  let lastCheck = Date.now();
  const checkSession = async () => {
    if (document.hidden || Date.now() - lastCheck < 300000) return;
    lastCheck = Date.now();
    try { await resumeAccount(); await permissionRequest("access", { entryKey: key }); }
    catch { lockAnalysis("登录状态或今日载具权限已变化，点击后重新验证。重新验证不扣红票。"); }
  };
  document.addEventListener("visibilitychange", checkSession);
  const interval = setInterval(checkSession, 300000);
  const expiry = setTimeout(() => lockAnalysis("今日载具权限已到期，重新进入时按新一天的名额检查。"), Math.max(1000, Date.parse(result.expiresAt) - Date.now() + 100));
  window.addEventListener("pagehide", () => { clearInterval(interval); clearTimeout(expiry); }, { once: true });
  window.addEventListener("storage", event => { if (event.key === "wt-account-change-v1") lockAnalysis("账号已退出或切换，请重新验证身份。"); });
  if (result.vehicleId !== vehicleId || result.geometrySha256 !== manifest[target.pack]?.sha256 || result.plaintextSha256 !== target.dataSha256)
    throw Error("分析权限与载具不匹配，请从弱点页重新进入。");
  const resource = result.resource;
  if (!resource || resource.name !== target.parameterResource || !/^[a-f0-9]{64}$/.test(resource.key)
    || !/^[a-f0-9]{24}$/.test(resource.iv) || resource.sha256 !== manifest[resource.name]?.sha256 || resource.size !== manifest[resource.name]?.size)
    throw Error("载具参数授权信息不完整。");
  status.textContent = "正在读取已授权的载具参数…";
  const cache = createModelCache(manifest, new URL(site.resourceBaseUrl), undefined, undefined, { onProgress });
  const bytes = await cache.read(resource.name);
  const fromHex = value => Uint8Array.from(value.match(/.{2}/g), v => parseInt(v, 16));
  const cipherKey = await crypto.subtle.importKey("raw", fromHex(resource.key), { name: "AES-GCM" }, false, ["decrypt"]);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromHex(resource.iv),
    additionalData: new TextEncoder().encode(`wt-protection-v1:${vehicleId}:${result.plaintextSha256}`) }, cipherKey, bytes);
  if (result.compression !== "gzip" || result.plaintextBytes !== target.dataBytes || target.dataBytes > 8 * 1024 * 1024)
    throw Error("载具参数编码信息不正确。");
  const reader = new Blob([decrypted]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks = []; let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      length += value.length;
      if (length > target.dataBytes) throw Error("载具参数大小异常。");
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  if (length !== target.dataBytes) throw Error("载具参数不完整。");
  const plain = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { plain.set(chunk, offset); offset += chunk.length; }
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", plain))].map(n => n.toString(16).padStart(2, "0")).join("");
  if (hash !== result.plaintextSha256) throw Error("载具参数完整性校验失败。");
  const data = JSON.parse(new TextDecoder().decode(plain));
  if (data.vehicleId !== vehicleId || data.schema !== 1) throw Error("载具参数身份不匹配。");
  return data;
}

export function switchLoadedVehicle(vehicleId) {
  const url = new URL(location.href); url.searchParams.set("vehicle", vehicleId); url.hash = ""; location.assign(url);
}

export function returnToWeakpoints(vehicleId) {
  const url = new URL(site.workbenchUrl);
  url.hash = `/weakpoints?vehicle=${encodeURIComponent(vehicleId)}`;
  location.assign(url);
}
