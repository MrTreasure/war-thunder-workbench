// Cache conversion happens in the decoding Worker; the UI only performs async IO.
const limit = 256 * 1024 * 1024;
async function collect(stream) {
  const reader = stream.getReader(), chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      length += value.length;
      if (length > limit) throw Error("解码缓存超出内存限制");
      chunks.push(value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  const out = new Uint8Array(length); let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}
const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
export async function encodeNativeCache(value) {
  const arrays = [], identities = new Map();
  const header = new TextEncoder().encode(JSON.stringify(value, (_key, item) => {
    if (!(item instanceof Uint8Array)) return item;
    if (!identities.has(item)) { identities.set(item, arrays.length); arrays.push(item); }
    return { nativeBytes: identities.get(item) };
  }));
  const size = 8 + arrays.length * 4 + header.length + arrays.reduce((s, a) => s + a.length, 0);
  if (size > limit) return null;
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  view.setUint32(0, header.length, true); view.setUint32(4, arrays.length, true);
  let at = 8;
  for (const array of arrays) { view.setUint32(at, array.length, true); at += 4; }
  bytes.set(header, at); at += header.length;
  for (const array of arrays) { bytes.set(array, at); at += array.length; }
  const compressed = await collect(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip")));
  const sum = new TextEncoder().encode(await digest(compressed));
  const result = new Uint8Array(64 + compressed.length); result.set(sum); result.set(compressed, 64);
  return result;
}
export async function decodeNativeCache(bytes) {
  if (bytes.length < 65 || bytes.length > limit) throw Error("无效的解码缓存");
  const compressed = bytes.subarray(64);
  if (new TextDecoder().decode(bytes.subarray(0, 64)) !== await digest(compressed)) throw Error("解码缓存校验失败");
  const raw = await collect(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip")));
  const view = new DataView(raw.buffer);
  const headerLength = view.getUint32(0, true), count = view.getUint32(4, true);
  if (count > 1000 || 8 + count * 4 + headerLength > raw.length) throw Error("解码缓存结构损坏");
  const header = raw.subarray(8 + count * 4, 8 + count * 4 + headerLength);
  let at = 8 + count * 4 + headerLength;
  const arrays = Array.from({ length: count }, (_, index) => {
    const length = view.getUint32(8 + index * 4, true);
    if (at + length > raw.length) throw Error("解码缓存截断");
    const array = raw.slice(at, at + length); at += length; return array;
  });
  if (at !== raw.length) throw Error("解码缓存长度错误");
  return JSON.parse(new TextDecoder().decode(header), (_key, item) => {
    if (item && typeof item === "object" && Object.hasOwn(item, "nativeBytes")) {
      if (!Number.isInteger(item.nativeBytes) || !arrays[item.nativeBytes]) throw Error("解码缓存引用损坏");
      return arrays[item.nativeBytes];
    }
    return item;
  });
}
