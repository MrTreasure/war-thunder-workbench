import { readFile, writeFile, open } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { createNativeDecoder } from "../../previews/protection-result/native-decoder.mjs";

const root = resolve(import.meta.dirname, "../..");
const directory = resolve(process.argv[2] || "artifacts/private-native-browser");
const client = process.argv[3];
if (!client) throw Error("Usage: prepare-native-registry.mjs <verified-inputs> <local-client>");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const source = await read(join(directory, "cdn-files.json"));
const chunks = await read(join(directory, "cdn-texture-chunks.json"));
if (chunks.mismatchedOrUnreadablePacks.length || chunks.manifestSha256 !== source.manifestSha256) throw Error("Unverified texture packs");
const normalized = await read(join(directory, "normalized-targets.json"));
const vehicles = await read(join(root, "data/protection-native-vehicles.json"));
const decode = await createNativeDecoder(await readFile(join(directory, "decoder.wasm")));
const resources = {}, targets = {}, textures = {}, report = [];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
async function file(path, label) {
  const entry = source.files.find(f => f.path === path);
  const bytes = await readFile(join(directory, "cdn-" + path.replaceAll("/", "_")));
  if (bytes.length !== entry.size || createHash("sha1").update(bytes).digest("hex") !== entry.sha1) throw Error(`Invalid official file: ${path}`);
  const digest = sha(bytes), name = `native-${label}.${digest.slice(0, 16)}.bin`;
  resources[name] = { path, offset: 0, size: bytes.length, fullSize: bytes.length, sha256: digest, label, contents: "官方原始资源 · 浏览器 WASM 解析" };
  return name;
}
const descriptor = await file("content/base/res/dynModelDesc.bin", "materials");
const handles = new Map();
try {
  for (const chunk of chunks.chunks) {
    let handle = handles.get(chunk.packPath);
    if (!handle) { handle = await open(join(client, chunk.packPath)); handles.set(chunk.packPath, handle); }
    const bytes = Buffer.alloc(chunk.size);
    const result = await handle.read(bytes, 0, chunk.size, chunk.offset);
    if (result.bytesRead !== chunk.size || sha(bytes) !== chunk.sha256) throw Error(`Changed texture: ${chunk.textureName}`);
    const begin = performance.now();
    const image = decode(3, bytes, { header: chunk.header32, maxEdge: 2048 });
    if (image.binary.length !== image.metadata.width * image.metadata.height * 4) throw Error("Invalid decoded image");
    report.push({ texture: chunk.textureName, tier: chunk.qualityTier, ...image.metadata, ms: Math.round(performance.now() - begin) });
    const name = `native-${chunk.textureName}-${chunk.qualityTier}.${chunk.sha256.slice(0, 16)}.bin`;
    resources[name] = { path: chunk.packPath, offset: chunk.offset, size: chunk.size, fullSize: source.files.find(f => f.path === chunk.packPath).size, sha256: chunk.sha256, label: chunk.textureName, contents: `${chunk.qualityTier === "hq" ? "高清" : "基础"} DDSx 贴图 · ${image.metadata.width} × ${image.metadata.height}` };
    const entry = textures[chunk.textureName] ??= {};
    if (entry[chunk.qualityTier]) throw Error(`Ambiguous texture: ${chunk.textureName}`);
    entry[chunk.qualityTier] = { key: name, header: chunk.header32 };
  }
} finally { for (const handle of handles.values()) await handle.close(); }
for (const vehicle of vehicles.vehicles) {
  const data = normalized[vehicle.id];
  const descriptorBytes = await readFile(join(directory, "cdn-content_base_res_dynModelDesc.bin"));
  const material = decode(0, descriptorBytes, { model: vehicle.model }).metadata;
  const textureNames = [...new Set(material.materials.flatMap(m => [m.color, m.normal, m.camo, m.occlusion]).filter(Boolean))];
  targets[vehicle.id] = { ...vehicle, descriptor, pack: await file(`content/base/res/tanks/${vehicle.id}.grp`, vehicle.id), textures, textureNames, data };
}
const registry = { schema: 1, version: source.version, bundle: source.bundle, manifestSha256: source.manifestSha256, defaultVehicleId: vehicles.defaultVehicleId, resources, targets };
await writeFile(join(root, "data/protection-native-registry.json"), JSON.stringify(registry) + "\n");
await writeFile(join(directory, "wasm-texture-check.json"), JSON.stringify({ runtime: "Node WebAssembly; not browser or GPU acceptance", report }, null, 2) + "\n");
console.log(`${Object.keys(targets).length} targets, ${report.length} verified DDSx images, ${Object.keys(resources).length} allowlisted ranges`);
