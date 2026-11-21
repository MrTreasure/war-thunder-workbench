import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "../..");
const secret = process.env.WT_PROTECTION_ASSET_KEY;
if (!/^[a-f0-9]{64}$/.test(secret ?? "")) throw Error("Private parameter encryption key is required");
const master = Buffer.from(secret, "hex");
const registryPath = join(root, "data/protection-native-registry.json");
const registry = JSON.parse(await readFile(registryPath));
const folder = join(root, "artifacts/private-native-browser/encrypted-parameters");
const accessFolder = join(root, "artifacts/private-native-browser/access-metadata");
await mkdir(folder, { recursive: true }); await mkdir(accessFolder, { recursive: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
for (const [name, resource] of Object.entries(registry.resources)) if (resource.kind === "parameters") delete registry.resources[name];
for (const target of Object.values(registry.targets)) {
  const data = await readFile(join(root, "data/generated/protection-targets", target.id + ".json"));
  if (sha(data) !== target.dataSha256) throw Error(`Parameter checksum mismatch: ${target.id}`);
  const key = createHmac("sha256", master).update(`wt-protection-parameters-v1\0${target.id}\0${target.dataSha256}`).digest();
  const aad = Buffer.from(`wt-protection-v1:${target.id}:${target.dataSha256}`);
  let metadata, payload;
  try {
    metadata = JSON.parse(await readFile(join(accessFolder, target.id + ".json")));
    if (metadata.plaintextSha256 !== target.dataSha256 || metadata.compression !== "gzip") throw Error("Changed parameters or encoding");
    payload = await readFile(join(folder, metadata.resource.name));
    if (sha(payload) !== metadata.resource.sha256) throw Error("Changed encrypted bytes");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(metadata.resource.iv, "hex"));
    decipher.setAAD(aad); decipher.setAuthTag(payload.subarray(-16));
    const plain = gunzipSync(Buffer.concat([decipher.update(payload.subarray(0, -16)), decipher.final()]));
    if (!plain.equals(data)) throw Error("Changed encryption key or data");
  } catch {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    payload = Buffer.concat([cipher.update(gzipSync(data, { level: 6 })), cipher.final(), cipher.getAuthTag()]);
    const hash = sha(payload), name = `native-params-${target.id}.${hash.slice(0, 16)}.bin`;
    metadata = { schema: 1, vehicleId: target.id, plaintextSha256: target.dataSha256, compression: "gzip", plaintextBytes: data.length,
      geometrySha256: registry.resources[target.pack].sha256,
      resource: { name, sha256: hash, size: payload.length, iv: iv.toString("hex") } };
    await writeFile(join(folder, name), payload);
    await writeFile(join(accessFolder, target.id + ".json"), JSON.stringify(metadata));
  }
  target.parameterResource = metadata.resource.name;
  registry.resources[metadata.resource.name] = { kind: "parameters", size: payload.length, sha256: metadata.resource.sha256,
    label: `${target.name} · 分析参数`, contents: "授权后解密 · Cloudflare 静态资源" };
}
await writeFile(registryPath, JSON.stringify(registry) + "\n");
console.log(`${Object.keys(registry.targets).length} encrypted parameter assets prepared; no key included in public registry`);
