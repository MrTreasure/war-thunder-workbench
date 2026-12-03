import { createNativeDecoder } from "./native-decoder.mjs";
import { usesLiveNativeLayers } from "./native-material-layers.mjs";
import { encodeNativeCache, decodeNativeCache } from "./native-cache.mjs";

let sequence = 0;
const pending = new Map();
const reads = new Map();
function read(key) {
  if (!reads.has(key)) reads.set(key, requestResource(key));
  return reads.get(key);
}
function requestResource(key) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    postMessage({ type: "resource", id, key });
  });
}
const phase = message => postMessage({ type: "phase", message });
const view = (binary, field, Type = Float32Array) => new Type(binary.buffer, binary.byteOffset + field.offset, field.count);

async function load({ target, resources, detail, wasm, exteriorOnly = false, portraitMaterialLayers = false, separateMaterialLayers = false }) {
  const layered = separateMaterialLayers || (usesLiveNativeLayers(target.id) && (!exteriorOnly || portraitMaterialLayers === true));
  phase("准备 WASM 原始资源解码器…");
  const decode = await createNativeDecoder(wasm);
  const keysToRead = [target.descriptor, target.pack];
  if (!exteriorOnly) keysToRead.push(target.collisionPack || target.pack, target.interiorPack || target.pack);
  const [descriptorBytes, pack, collisionSource, interiorSource] = await Promise.all(keysToRead.map(read));
  const { metadata: descriptor } = decode(0, descriptorBytes, { model: target.model });
  phase("解析原始载具几何与碰撞部件…");
  const options = { model: target.model, lod: detail ? 0 : 1, rigidMaterials: descriptor.rigidMaterials, materialCount: descriptor.materials.length };
  const exterior = decode(1, pack, options);
  let motion, collision, interior;
  if (!exteriorOnly) {
    motion = decode(1, pack, { ...options, lod: 2 });
    collision = decode(4, collisionSource, options).metadata;
    const xrayName = target.model + "_xray";
    const xrayDescriptor = decode(0, descriptorBytes, { model: xrayName }).metadata;
    interior = decode(1, interiorSource, { model: xrayName, lod: 0, rigidMaterials: xrayDescriptor.rigidMaterials, materialCount: xrayDescriptor.materials.length });
  }
  const hidden = new Set(target.data.rendering.hiddenNodes);
  exterior.metadata.meshes = exterior.metadata.meshes.filter(m => !hidden.has(m.node));
  if (motion) motion.metadata.meshes = motion.metadata.meshes.filter(m => !hidden.has(m.node));
  const images = new Map();
  const keys = [...new Set(descriptor.materials.flatMap(m => [m.color, exteriorOnly && !layered ? null : m.normal, m.camo, m.occlusion]).filter(Boolean))];
  let cursor = 0, decodedTextures = 0;
  // Four compressed downloads overlap; CPU decoding stays in this Worker.
  await Promise.all(Array.from({ length: Math.min(4, keys.length) }, async () => {
    while (cursor < keys.length) {
      const name = keys[cursor++];
      const candidates = target.textures[name];
      const entry = detail ? candidates?.hq ?? candidates?.base : candidates?.base ?? candidates?.hq;
      if (!entry || !resources[entry.key]) throw Error(`缺少已验证贴图：${name}`);
      const raw = await read(entry.key);
      images.set(name, decode(3, raw, { header: entry.header, maxEdge: exteriorOnly && !layered ? 512 : detail ? 2048 : 1024 }));
      phase(`WASM 解码贴图 ${++decodedTextures} / ${keys.length}`);
    }
  }));
  const materials = [], bakedImages = new Map(), normalImages = new Map();
  const combination = m => JSON.stringify([m.color, m.camo, m.occlusion, m.blend, m.cutoff]);
  for (const [index, material] of descriptor.materials.entries()) {
    phase(`整理材质 ${index + 1} / ${descriptor.materials.length}`);
    const color = images.get(material.color), camo = images.get(material.camo), ao = images.get(material.occlusion);
    const key = combination(material);
    let baked = bakedImages.get(key) ?? color;
    if (!layered && !bakedImages.has(key) && color && (camo || ao)) {
      const meshes = exterior.metadata.meshes.filter(m => combination(descriptor.materials[m.material]) === key && m.hasUv1);
      const triangles = new Float32Array(meshes.reduce((sum, m) => sum + m.indices.count * 4, 0));
      let offset = 0;
      for (const mesh of meshes) {
        const uv = view(exterior.binary, mesh.uv), uv1 = view(exterior.binary, mesh.uv1);
        for (const i of view(exterior.binary, mesh.indices, Uint32Array)) {
          triangles.set([uv[i * 2], uv[i * 2 + 1], uv1[i * 2], uv1[i * 2 + 1]], offset);
          offset += 4;
        }
      }
      const input = new Uint8Array(color.binary.length + (camo?.binary.length ?? 0) + (ao?.binary.length ?? 0) + triangles.byteLength);
      let cursor = 0;
      const image = value => {
        if (!value) return null;
        const item = { ...value.metadata, offset: cursor };
        input.set(value.binary, cursor); cursor += value.binary.length;
        return item;
      };
      const opts = { color: image(color), camo: image(camo), ao: image(ao), trianglesOffset: cursor, triangleCount: triangles.length / 12, opaque: !material.blend && material.cutoff === null };
      input.set(new Uint8Array(triangles.buffer), cursor);
      baked = decode(5, input, opts);
    }
    bakedImages.set(key, baked);
    let normal = null, roughMetal = null;
    const packed = images.get(material.normal);
    if (normalImages.has(material.normal)) {
      ({ normal, roughMetal } = normalImages.get(material.normal));
    } else if (packed) {
      const pixels = packed.binary, normals = new Uint8Array(pixels.length), mr = new Uint8Array(pixels.length);
      for (let i = 0; i < pixels.length; i += 4) {
        const x = pixels[i + 3] / 127.5 - 1, y = -(pixels[i + 1] / 127.5 - 1);
        normals.set([Math.round((x + 1) * 127.5), Math.round((y + 1) * 127.5), Math.round((Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5), 255], i);
        mr.set([0, 255 - pixels[i], pixels[i + 2], 255], i);
      }
      normal = { metadata: packed.metadata, binary: normals };
      roughMetal = { metadata: packed.metadata, binary: mr };
      normalImages.set(material.normal, { normal, roughMetal });
    }
    materials.push({ ...material, colorName: material.color, color: baked ?? null, normal, roughMetal,
      ...(layered ? { camoLayer: camo ?? null, occlusionLayer: ao ?? null } : {}),
    });
  }
  if (exteriorOnly) { complete({ exterior, materials }); return; }
  const data = structuredClone(target.data);
  data.collision = collision;
  for (const node of collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ""));
  const result = { exterior, motion, interior, materials, data };
  let cached = null;
  try { phase("压缩已解析资源，供下次直接读取…"); cached = await encodeNativeCache(result); } catch { /* Cache is optional. */ }
  complete(result, cached);
}
function complete(result, cached = null) {
  const transfers = new Set([result.exterior, result.motion, result.interior].filter(Boolean).map(section => section.binary.buffer));
  for (const material of result.materials)
    for (const image of [material.color, material.normal, material.roughMetal, material.camoLayer, material.occlusionLayer]) if (image) transfers.add(image.binary.buffer);
  if (cached) transfers.add(cached.buffer);
  postMessage({ type: "complete", result, cached }, [...transfers]);
}

self.onmessage = ({ data }) => {
  if (data.type === "resource") {
    const item = pending.get(data.id);
    if (!item) return;
    pending.delete(data.id);
    if (data.error) item.reject(Error(data.error)); else item.resolve(data.bytes);
  } else if (data.type === "load") {
    load(data).catch(error => postMessage({ type: "error", message: error.message }));
  } else if (data.type === "cached") {
    decodeNativeCache(data.bytes).then(result => {
      if (result.data.vehicleId !== data.vehicleId) throw Error("解码缓存车型不匹配");
      complete(result);
    }).catch(() => postMessage({ type: "cache-invalid" }));
  }
};
