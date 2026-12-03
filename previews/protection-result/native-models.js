import * as THREE from "three";
import { createModelCache, openModelDirectory } from "./model-cache.mjs";
import { cacheRevision, withResourceLock } from "./resource-storage.mjs";
import { createFrontalPartLookup, frontalPaintKind } from "./frontal-map-mask.mjs";
import { batchExterior } from "./render-models.js";
import { applyNativeLayers, usesLiveNativeLayers } from "./native-material-layers.mjs";
import site from "../../data/protection-site.json" with { type: "json" };

export function createNativeLoader(registry, manifest, base, phase, progress) {
  const cache = createModelCache(manifest, base, undefined, (url, options) => {
    const name = url.pathname.split("/").pop();
    const resource = registry.resources[name];
    return fetch(resource ? new URL(name, site.resourceBaseUrl) : url, options);
  }, { onProgress(event) {
    progress?.event(event);
  } });
  let active = null;
  window.addEventListener("pagehide", () => active?.terminate());
  return async function load(id, detail) {
    if (!registry.targets[id]) throw Error("载具不在已验证的资源清单中");
    active?.terminate();
    const revision = cacheRevision();
    const signature = new TextEncoder().encode(JSON.stringify([registry.targets[id], NATIVE_WORKER_FILE, manifest[registry.wasm].sha256, detail]));
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", signature))].map(b => b.toString(16).padStart(2, "0")).join("");
    const cacheName = `native-decoded-${id}-${detail ? "hq" : "base"}.${hash.slice(0, 16)}.bin`;
    manifest[cacheName] = { label: `${registry.targets[id].name} · ${detail ? "高清" : "基础"}解析缓存`, contents: "已解析几何与材质 · 下次免解码" };
    phase("检查本地模型与贴图缓存…");
    let directory = null, cached = null;
    try {
      directory = await openModelDirectory();
      const file = await (await directory.getFileHandle(cacheName)).getFile();
      if (file.size <= 256 * 1024 * 1024) cached = new Uint8Array(await file.arrayBuffer());
    } catch { /* Missing or unavailable OPFS falls back to raw resources. */ }
    const wasm = await cache.read(registry.wasm);
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL(NATIVE_WORKER_FILE, base));
      active = worker;
      const stop = () => { worker.terminate(); if (active === worker) active = null; };
      worker.onmessage = async ({ data }) => {
        if (data.type === "phase") phase(data.message);
        else if (data.type === "complete") {
          stop();
          progress?.skip([registry.targets[id].pack, registry.targets[id].collisionPack, registry.targets[id].interiorPack, registry.targets[id].descriptor, ...Object.values(registry.targets[id].textures).map(t => (t.hq ?? t.base).key)]);
          progress?.done(2);
          if (directory && data.cached) {
            phase("保存已解析的模型与贴图…");
            try {
              await withResourceLock(async () => {
                if (revision !== cacheRevision()) return;
                const handle = await directory.getFileHandle(cacheName, { create: true });
                const stream = await handle.createWritable();
                try { await stream.write(data.cached); await stream.close(); }
                catch (error) { await stream.abort().catch(() => {}); throw error; }
              });
            } catch { /* Cache failure must not hide a successfully decoded vehicle. */ }
          }
          resolve(data.result);
        }
        else if (data.type === "cache-invalid") start();
        else if (data.type === "error") { stop(); reject(Error(data.message)); }
        else if (data.type === "resource") {
          try {
            if (!registry.resources[data.key]) throw Error("资源未登记");
            const bytes = await cache.read(data.key);
            if (active === worker) worker.postMessage({ type: "resource", id: data.id, bytes }, [bytes]);
          } catch (error) {
            if (active === worker) worker.postMessage({ type: "resource", id: data.id, error: error.message });
          }
        }
      };
      worker.onerror = () => { stop(); reject(Error("原始资源 Worker 解码失败")); };
      const start = () => worker.postMessage({ type: "load", target: registry.targets[id], resources: registry.resources, detail, wasm }, [wasm]);
      if (cached) {
        phase("恢复已解析的模型与贴图…");
        worker.postMessage({ type: "cached", vehicleId: id, bytes: cached }, [cached.buffer]);
      } else start();
    });
  };
}

function geometry(binary, mesh) {
  const result = new THREE.BufferGeometry();
  for (const [name, field, size] of [["position", "positions", 3], ["normal", "normals", 3], ["uv", "uv", 2]]) {
    const item = mesh[field];
    result.setAttribute(name, new THREE.BufferAttribute(new Float32Array(binary.buffer, binary.byteOffset + item.offset, item.count), size));
  }
  result.setIndex(new THREE.BufferAttribute(new Uint32Array(binary.buffer, binary.byteOffset + mesh.indices.offset, mesh.indices.count), 1));
  return result;
}

export function nativeExterior(decoded, { software, anisotropy, motion = false, sharedMaterials = null, portraitMaterialLayers = false, frontalMapDisplay = null, articulated = false }) {
  frontalMapDisplay?.setParts?.(decoded.data?.parts);
  const liveLayers = usesLiveNativeLayers(decoded.data?.vehicleId)
    || decoded.materials.some(material => material.camoLayer || material.occlusionLayer);
  const frontalPart = frontalMapDisplay ? createFrontalPartLookup(decoded.data?.parts) : null;
  const layerMaterials = liveLayers ? new Set([decoded.exterior, decoded.motion]
    .filter(Boolean).flatMap(section => section.metadata.meshes.filter(mesh => mesh.hasUv1).map(mesh => mesh.material))) : null;
  const textures = new WeakMap();
  const texture = (image, color = false) => {
    if (!image) return null;
    if (textures.has(image.binary)) return textures.get(image.binary);
    const map = new THREE.DataTexture(image.binary, image.metadata.width, image.metadata.height);
    map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true; map.anisotropy = anisotropy; map.needsUpdate = true;
    textures.set(image.binary, map);
    return map;
  };
  const shared = new Map();
  sharedMaterials?.traverse(mesh => { if (mesh.isMesh) shared.set(mesh.material.name, mesh.material); });
  const materials = decoded.materials.map((m, index) => {
    if (sharedMaterials) {
      if (!shared.has(m.name)) return null;
      return shared.get(m.name);
    }
    const common = { name: m.name, map: texture(m.color, true), side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide, transparent: m.blend, alphaTest: m.cutoff ?? 0 };
    const mr = software ? null : texture(m.roughMetal);
    const material = software ? new THREE.MeshLambertMaterial(common) : new THREE.MeshStandardMaterial({
      ...common, normalMap: texture(m.normal), roughnessMap: mr, metalnessMap: mr, metalness: mr ? 1 : 0, roughness: mr ? 1 : 0.8,
    });
    if (layerMaterials?.has(index)) applyNativeLayers(material, texture(m.camoLayer, true), texture(m.occlusionLayer));
    frontalMapDisplay?.patchMaterial(material);
    return material;
  });
  const source = motion ? decoded.motion : decoded.exterior, root = new THREE.Group();
  for (const entry of source.metadata.meshes) {
    if (!materials[entry.material]) continue;
    const mesh = new THREE.Mesh(geometry(source.binary, entry), materials[entry.material]);
    const nativeLayers = liveLayers && (mesh.material.nativeCamouflageMap || mesh.material.nativeOcclusionMap);
    if (portraitMaterialLayers || nativeLayers) {
      const uv = new Float32Array(source.binary.buffer, source.binary.byteOffset + entry.uv1.offset, entry.uv1.count);
      const coverage = new Float32Array(uv.length / 2).fill(entry.hasUv1 ? 1 : 0);
      if (portraitMaterialLayers) {
        mesh.geometry.setAttribute("portraitUv1", new THREE.BufferAttribute(uv, 2));
        mesh.geometry.setAttribute("portraitHasUv1", new THREE.BufferAttribute(coverage, 1));
      }
      if (nativeLayers) {
        mesh.geometry.setAttribute("nativeLayerUv", new THREE.BufferAttribute(uv, 2));
        mesh.geometry.setAttribute("nativeLayerWeight", new THREE.BufferAttribute(coverage, 1));
      }
    }
    if (frontalMapDisplay) {
      const { part, id } = frontalPart(entry.node);
      const kind = articulated ? 0 : frontalPaintKind(entry.node, part, frontalMapDisplay.fenderMask, decoded.materials[entry.material]);
      const count = mesh.geometry.attributes.position.count;
      mesh.geometry.setAttribute("frontalPaint", new THREE.Uint8BufferAttribute(new Uint8Array(count).fill(kind), 1));
      mesh.geometry.setAttribute("frontalPartId", new THREE.Uint16BufferAttribute(new Uint16Array(count).fill(id), 1));
    }
    mesh.name = entry.node;
    mesh.castShadow = mesh.receiveShadow = !software;
    root.add(mesh);
  }
  if (articulated) return root;
  const batched = batchExterior(root);
  batched.traverse(mesh => { if (mesh.isMesh) { mesh.castShadow = mesh.receiveShadow = !software; if (sharedMaterials) mesh.userData.sharedMaterial = true; } });
  return batched;
}

export function nativeInterior(decoded) {
  const root = new THREE.Group(), source = decoded.interior;
  const mapping = decoded.data.rendering.xrayParts;
  for (const entry of source.metadata.meshes) {
    if (!Object.hasOwn(mapping, entry.node)) continue;
    const mesh = new THREE.Mesh(geometry(source.binary, entry), new THREE.MeshLambertMaterial());
    mesh.userData.protectionPart = mapping[entry.node];
    root.add(mesh);
  }
  return root;
}
