import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { serialize, deserialize } from 'node:v8';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNativeDecoder } from '../../previews/protection-result/native-decoder.mjs';
import { createProtectionEngine } from '../../previews/protection-result/engine/index.mjs';

const root = resolve(import.meta.dirname, '../..');
const defaults = {
  resourceDirectory: '/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources',
  cacheDirectory: join(root, 'artifacts/private-native-browser/capture-fields'),
  manifestPath: join(root, 'artifacts/private-native-browser/recapture-20261121/manifest.json'),
  registryPath: join(root, 'data/protection-native-registry.json'),
  parametersDirectory: join(root, 'data/generated/protection-targets'),
  decoderPath: join(root, 'artifacts/private-native-browser/decoder.wasm'),
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
const identity = value => sha(JSON.stringify(canonical(value)));
function requireValue(condition, message) { if (!condition) throw Error(message); }
function verify(bytes, hash, length, label) {
  requireValue(/^[a-f0-9]{64}$/.test(hash ?? '') && sha(bytes) === hash, `${label}: SHA-256 mismatch`);
  requireValue(Number.isSafeInteger(length) && bytes.byteLength === length, `${label}: byte length mismatch`);
}

// Hash the complete local import closure, including JSON inputs, rather than a
// Git revision (the capture intentionally uses the current dirty workspace).
async function sourceSnapshot() {
  const files = new Map();
  async function visit(path) {
    path = resolve(path);
    if (files.has(path)) return;
    const bytes = await readFile(path);
    files.set(path, { path: relative(root, path), bytes: bytes.length, sha256: sha(bytes) });
    if (!/\.(?:mjs|js)$/.test(path)) return;
    const imports = bytes.toString().matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)["'](\.[^"']+)["']/g);
    for (const match of imports) await visit(resolve(dirname(path), match[1]));
  }
  await visit(fileURLToPath(import.meta.url));
  const records = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
  return { sha256: identity(records), files: records };
}
// Node caches imports. Never label a previously loaded engine as newer on-disk
// code when a long-running capture runner sees workspace edits between targets.
const loadedSources = await sourceSnapshot();
function abort(signal) { signal?.throwIfAborted(); }
function validateFrame(frame) {
  if (!frame) return;
  requireValue(!frame.projection || frame.projection === 'frontal', 'Only fixed frontal frames are supported');
  requireValue(['width', 'height'].every(key => Number.isInteger(frame[key]) && frame[key] > 0)
    && frame.width * frame.height <= 60000, 'Invalid fixed frontal dimensions');
  requireValue(['minX', 'maxX', 'startX', 'maxY', 'minZ', 'step'].every(key => Number.isFinite(frame[key]))
    && frame.maxX > frame.minX && frame.step > 0 && frame.startX > frame.maxX, 'Invalid fixed frontal frame');
}

/** Offline only. originalRecord accepts a historical portrait or its sourceRecord.
 * Buffers retain unknown code 3 and NaN margins; transfer their .buffer to the
 * browser without JSON conversion. No rendering, downloads, or ammunition fallback.
 * Optional path overrides support isolated local tests. Cache files must stay in
 * this repository's ignored artifacts tree. frame omitted = engine default grid.
 */
export async function prepareCaptureField(options = {}) {
  const { vehicleId, originalRecord, frame: requestedFrame, onProgress, signal } = options;
  requireValue(typeof vehicleId === 'string' && /^[a-z0-9_]+$/.test(vehicleId), 'Invalid vehicleId');
  validateFrame(requestedFrame);
  const paths = { ...defaults, ...options };
  const cacheDirectory = resolve(paths.cacheDirectory);
  requireValue(cacheDirectory.startsWith(join(root, 'artifacts') + sep), 'Capture cache must be in ignored artifacts/');
  abort(signal);
  const manifestBytes = await readFile(paths.manifestPath), manifest = JSON.parse(manifestBytes);
  const portrait = manifest.portraits?.[vehicleId];
  requireValue(portrait && portrait.vehicleId === vehicleId, `Missing historical portrait: ${vehicleId}`);
  const sourceRecord = portrait.sourceRecord;
  if (originalRecord !== undefined) {
    const supplied = originalRecord && Object.hasOwn(originalRecord, 'sourceRecord') ? originalRecord.sourceRecord : originalRecord;
    requireValue(identity(supplied) === identity(sourceRecord), 'originalRecord differs from historical sourceRecord');
  }
  const role = portrait.role;
  requireValue(['distribution', 'neutral-exterior'].includes(role), `Unsupported historical role: ${role}`);
  requireValue(role === 'neutral-exterior' ? sourceRecord === null : !!sourceRecord, 'Historical role/sourceRecord mismatch');
  const historical = { manifestSha256: sha(manifestBytes), manifestVersion: manifest.version,
    portraitSha256: identity(portrait), sourceRecordSha256: sourceRecord ? identity(sourceRecord) : null,
    datasetSHA256: sourceRecord?.datasetSHA256 ?? null, ammoSHA256: sourceRecord?.ammoSHA256 ?? null,
    imageSHA256: sourceRecord?.imageSHA256 ?? null, renderedImageSHA256: portrait.sha256,
    samplesSha256: portrait.samplesSha256 ?? null, sourceRecord: structuredClone(sourceRecord) };
  const metadata = { criterion: 'armor', scope: 'armor', projection: 'fixed-frontal',
    targetState: 'fresh', distanceMeaning: 'penetration-table-only', historicalSamplingReused: false,
    solver: 'shared-engine.sampleFrontalMap', role };
  if (role === 'neutral-exterior') return { vehicleId, role, texels: null, surfaceTexels: null, margins: null,
    frame: null, marked: 0, metadata, provenance: { historical, current: null }, cache: { hit: false, key: null } };

  const attackerId = sourceRecord.attacker?.id, ammoId = sourceRecord.ammo?.id;
  const distanceM = sourceRecord.ammo?.distanceM ?? sourceRecord.distanceM;
  requireValue(typeof attackerId === 'string' && attackerId.length > 0, 'Missing historical attacker.id');
  requireValue(typeof ammoId === 'string' && ammoId.length > 0, 'Missing historical ammo.id');
  requireValue(Number.isFinite(distanceM) && distanceM >= 0, 'Missing/invalid historical distanceM');
  if (sourceRecord.distanceM !== undefined) requireValue(distanceM === sourceRecord.distanceM, 'Historical distanceM conflict');
  const conditions = { vehicleId, attackerId, ammoId, distanceM, criterion: 'armor', targetState: 'fresh', direction: [-1, 0, 0] };
  const registryBytes = await readFile(paths.registryPath), registry = JSON.parse(registryBytes);
  const target = registry.targets?.[vehicleId];
  requireValue(target?.id === vehicleId, `Missing current target: ${vehicleId}`);
  const parameters = await readFile(join(paths.parametersDirectory, `${vehicleId}.json`));
  verify(parameters, target.dataSha256, target.dataBytes, 'Current parameters');
  const data = JSON.parse(parameters);
  requireValue(data.vehicleId === vehicleId, 'Parameter vehicle identity mismatch');
  const ammoBytes = await readFile(join(root, 'data/protection-ammunition.json'));
  const ammoLibrary = JSON.parse(ammoBytes);
  // This ordering exactly matches createProtectionEngine's library override.
  const shell = new Map([...data.shells, ...ammoLibrary.shells].map(shell => [shell.id, shell])).get(ammoId);
  requireValue(shell, `Missing historical ammo in current engine: ${ammoId}`);
  const packKey = target.collisionPack ?? target.pack, resource = registry.resources?.[packKey];
  requireValue(typeof packKey === 'string' && packKey === packKey.split('/').at(-1)
    && !packKey.includes('\\') && resource, 'Missing/invalid collision pack resource');
  const packBytes = await readFile(join(paths.resourceDirectory, packKey));
  verify(packBytes, resource.sha256, resource.size, 'Original collision pack');
  const wasmBytes = await readFile(paths.decoderPath), sources = await sourceSnapshot();
  requireValue(sources.sha256 === loadedSources.sha256, 'Engine sources changed since import; use a fresh Node process');
  const current = { registrySha256: sha(registryBytes), dataSha256: sha(parameters), dataBytes: parameters.length,
    ammunitionSha256: sha(ammoBytes), selectedAmmoSha256: identity(shell), engineSourceSha256: sources.sha256,
    engineSources: sources.files, decoderWasmSha256: sha(wasmBytes), collisionPack: packKey,
    collisionPackSha256: sha(packBytes), collisionPackBytes: packBytes.length, registryVersion: registry.version };
  const provenance = { historical, current, conditions, interpretation: 'Current armor solver resampling historical attack conditions; not historical sample/version parity' };
  const key = identity({ schema: 1, current, historical, conditions, frame: requestedFrame ?? 'shared-engine-default' });
  const cachePath = join(cacheDirectory, `${key}.bin`), receiptPath = join(cacheDirectory, `${key}.json`);
  try {
    const receipt = JSON.parse(await readFile(receiptPath));
    requireValue(receipt.key === key, 'Cache identity mismatch');
    const bytes = await readFile(cachePath);
    verify(bytes, receipt.sha256, receipt.bytes, 'Cached field');
    const field = deserialize(bytes);
    validateFrame(field.frame);
    const cells = field.frame.width * field.frame.height;
    requireValue(field.texels instanceof Uint8Array && field.texels.length === cells * 4
      && field.surfaceTexels instanceof Uint8Array && field.surfaceTexels.length === cells * 4
      && field.margins instanceof Float32Array && field.margins.length === cells, 'Invalid cached buffers');
    abort(signal);
    return { ...field, texels: field.texels.slice(), surfaceTexels: field.surfaceTexels.slice(), margins: field.margins.slice(),
      provenance, metadata, cache: { hit: true, key, path: cachePath } };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error; // Corruption is explicit, never silently used.
  }
  abort(signal);
  const started = performance.now();
  const decode = await createNativeDecoder(wasmBytes);
  data.collision = decode(4, packBytes, { model: target.model }).metadata;
  const hidden = new Set(data.rendering.hiddenNodes);
  for (const node of data.collision.nodes) node.enabled = !hidden.has(node.name.replace(/_dm$/, ''));
  const engine = createProtectionEngine(data, { datasetId: sha(parameters) });
  const sampleStarted = performance.now();
  let final;
  for await (const chunk of engine.sampleFrontalMap({ ammoId, distanceM, criterion: 'armor', frame: requestedFrame },
    { cancelled: () => signal?.aborted ?? false, pause: () => new Promise(done => setImmediate(done)) })) {
    if (chunk.done) final = chunk;
    onProgress?.({ progress: chunk.progress, stride: chunk.stride, done: chunk.done,
      width: chunk.frame.width, height: chunk.frame.height, elapsedMs: performance.now() - sampleStarted });
  }
  abort(signal);
  requireValue(final?.done, 'Full frontal sampling did not complete');
  const sampleMs = performance.now() - sampleStarted;
  requireValue((await sourceSnapshot()).sha256 === sources.sha256, 'Engine sources changed during sampling; retry in a fresh Node process');
  let marked = 0, unknown = 0;
  for (let i = 0; i < final.texels.length; i += 4) {
    if (final.texels[i] === 1 || final.texels[i] === 2) marked++;
    if (final.texels[i] === 3) unknown++;
  }
  const field = { vehicleId, role, texels: final.texels, surfaceTexels: final.surfaceTexels, margins: final.margins,
    frame: final.frame, marked, unknown, cells: final.frame.width * final.frame.height,
    timing: { sampleMs, totalMs: performance.now() - started } };
  const bytes = serialize(field);
  await mkdir(cacheDirectory, { recursive: true });
  // Atomic files; receipt last. An interrupted write cannot validate a partial buffer.
  const temporary = join(cacheDirectory, `${key}.${randomUUID()}.tmp`);
  await writeFile(temporary, bytes);
  await rename(temporary, cachePath);
  const receiptTemporary = `${temporary}.json`;
  await writeFile(receiptTemporary, JSON.stringify({ key, bytes: bytes.length, sha256: sha(bytes), metadata, provenance }));
  await rename(receiptTemporary, receiptPath);
  return { ...field, metadata, provenance, cache: { hit: false, key, path: cachePath } };
}
