import settings from "../../src/config/player-stats.json";
import site from "../../data/protection-site.json";
import { createModelCache } from "./model-cache.mjs";

export async function authorizeProtection(vehicleId, status, target, manifest, onProgress = () => {}) {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const storageKey = `wt-protection-access-v1:${vehicleId}`;
  let key = fragment.get("entry");
  if (key && /^[a-f0-9]{64}$/.test(key)) {
    try { sessionStorage.setItem(storageKey, key); } catch {}
    history.replaceState(history.state, "", location.pathname + location.search);
  } else {
    try { key = sessionStorage.getItem(storageKey); } catch {}
  }
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw Error("请从研发工作台的弱点页进入击毁分析。");
  status.textContent = "正在验证分析权限…";
  const response = await fetch(`${settings.apiBaseUrl}/${PROTECTION_API_PREFIX}/access`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "omit", body: JSON.stringify({ entryKey: key }), signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) { try { sessionStorage.removeItem(storageKey); } catch {} }
    throw Error(result?.message || "无法验证分析权限，请返回弱点页重试。");
  }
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

export function returnToWeakpoints(vehicleId) {
  const url = new URL(site.workbenchUrl);
  url.hash = `/weakpoints?vehicle=${encodeURIComponent(vehicleId)}`;
  location.assign(url);
}
