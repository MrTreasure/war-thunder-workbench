import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { prepareCaptureField } from './prepare-capture-field.mjs';
import { createNativeDecoder } from '../../previews/protection-result/native-decoder.mjs';
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from '../../previews/protection-result/engine/index.mjs';
import { frontalMapOrigin } from '../../previews/protection-result/frontal-map.mjs';

const root = resolve(import.meta.dirname, '../..');
const vehicleId = 'ussr_t_80ud';
const frame = { width: 2, height: 1, startX: 7.151970486, minX: -4, maxX: 7, maxY: .5305, minZ: -.2765, step: .001 };
const manifestPath = join(root, 'artifacts/private-native-browser/recapture-20261121/manifest.json');
const resourceDirectory = '/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources';

test('offline capture keeps historical conditions, equals complete engine armor rays, and verifies reusable typed cache', async t => {
  const artifacts = join(root, 'artifacts/private-native-browser');
  await mkdir(artifacts, { recursive: true });
  const directory = await mkdtemp(join(artifacts, 'capture-field-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const manifest = JSON.parse(await readFile(manifestPath));
  const originalRecord = manifest.portraits[vehicleId];
  const cacheDirectory = join(directory, 'cache');
  const options = { vehicleId, originalRecord, frame, cacheDirectory, resourceDirectory };
  let progress = 0;
  const field = await prepareCaptureField({ ...options, onProgress: p => { if (p.done) progress++; } });
  assert.equal(progress, 1);
  assert.equal(field.cache.hit, false);
  assert.equal(field.cells, 2);
  assert.deepEqual(field.frame, frame);
  assert.equal(field.metadata.criterion, 'armor');
  assert.equal(field.metadata.scope, 'armor');
  assert.equal(field.metadata.historicalSamplingReused, false);
  assert.equal(field.provenance.conditions.attackerId, originalRecord.sourceRecord.attacker.id);
  assert.equal(field.provenance.conditions.ammoId, originalRecord.sourceRecord.ammo.id);
  assert.equal(field.provenance.conditions.distanceM, originalRecord.sourceRecord.ammo.distanceM);
  assert.equal(field.provenance.historical.datasetSHA256, originalRecord.sourceRecord.datasetSHA256);
  assert.notEqual(field.provenance.current.dataSha256, field.provenance.historical.datasetSHA256);
  for (const key of ['engineSourceSha256', 'ammunitionSha256', 'selectedAmmoSha256', 'decoderWasmSha256', 'collisionPackSha256'])
    assert.match(field.provenance.current[key], /^[a-f0-9]{64}$/);

  const registry = JSON.parse(await readFile(join(root, 'data/protection-native-registry.json')));
  const target = registry.targets[vehicleId];
  const data = JSON.parse(await readFile(join(root, `data/generated/protection-targets/${vehicleId}.json`)));
  const decode = await createNativeDecoder(await readFile(join(root, 'artifacts/private-native-browser/decoder.wasm')));
  data.collision = decode(4, await readFile(join(resourceDirectory, target.collisionPack ?? target.pack)), { model: target.model }).metadata;
  for (const node of data.collision.nodes) node.enabled = !data.rendering.hiddenNodes.includes(node.name.replace(/_dm$/, ''));
  const engine = createProtectionEngine(data);
  const codes = { penetrated: 1, stopped: 2, unknown: 3, miss: 0 };
  for (let x = 0; x < frame.width; x++) {
    const result = engine.evaluate({ schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES, vehicleId,
      ammoId: originalRecord.sourceRecord.ammo.id, distanceM: originalRecord.sourceRecord.ammo.distanceM,
      targetState: 'fresh', ray: { origin: frontalMapOrigin(frame, x, 0), direction: [-1, 0, 0] } });
    assert.equal(field.texels[x * 4], codes[result.verdicts.armor]);
  }
  const cached = await prepareCaptureField(options);
  assert.equal(cached.cache.hit, true);
  for (const key of ['texels', 'surfaceTexels', 'margins']) {
    assert.deepEqual(cached[key], field[key]);
    assert.equal(cached[key].byteLength, cached[key].buffer.byteLength, 'browser transfer owns exactly the intended bytes');
    assert.equal(cached[key].byteOffset, 0);
  }
  assert(cached.margins instanceof Float32Array);
  assert(cached.texels instanceof Uint8Array);

  await t.test('historical sourceRecord input works without its portrait envelope', async () => {
    assert.equal((await prepareCaptureField({ ...options, originalRecord: originalRecord.sourceRecord })).cache.hit, true);
  });
  await t.test('a different frame gets a different cache identity', async () => {
    const other = await prepareCaptureField({ ...options, frame: { ...frame, width: 1 } });
    assert.notEqual(other.cache.key, field.cache.key);
    assert.equal(other.cells, 1);
  });
  await t.test('unknown and unpainted cells keep their original code and NaN margin through cache', async () => {
    for (const [code, y, z] of [[3, 2.7031147905376214, -.6552040251449016], [0, 2.75124114144914, -1.9305523243001355]]) {
      const localFrame = { ...frame, width: 1, step: .001, maxY: y + .0005, minZ: z - .0005 };
      const local = { ...options, frame: localFrame };
      const fresh = await prepareCaptureField(local), stored = await prepareCaptureField(local);
      for (const value of [fresh, stored]) {
        assert.equal(value.texels[0], code);
        assert(Number.isNaN(value.margins[0]));
        assert.equal(value.marked, 0);
        assert.equal(value.unknown, code === 3 ? 1 : 0);
      }
    }
  });
  await t.test('tampered cached bytes fail SHA validation', async () => {
    const bytes = await readFile(cached.cache.path);
    bytes[0] ^= 1;
    await writeFile(cached.cache.path, bytes);
    await assert.rejects(prepareCaptureField(options), /Cached field: SHA-256 mismatch/);
  });
  await t.test('changing historical ammo through originalRecord is refused', async () => {
    const changed = structuredClone(originalRecord);
    changed.sourceRecord.ammo.id = '120mm_dm13';
    await assert.rejects(prepareCaptureField({ ...options, originalRecord: changed }), /differs from historical/);
  });
  await t.test('missing current ammo errors explicitly without fallback', async () => {
    const changed = structuredClone(manifest);
    changed.portraits[vehicleId].sourceRecord.ammo.id = 'missing-historical-ammo';
    const path = join(directory, 'missing-ammo.json');
    await writeFile(path, JSON.stringify(changed));
    await assert.rejects(prepareCaptureField({ ...options, originalRecord: undefined, manifestPath: path }), /Missing historical ammo.*missing-historical-ammo/);
  });
  await t.test('neutral exterior needs no native resources and never invents ammo or distribution', async () => {
    const changed = structuredClone(manifest);
    changed.portraits[vehicleId] = { vehicleId, role: 'neutral-exterior', sourceRecord: null, marked: 0 };
    const path = join(directory, 'neutral.json');
    await writeFile(path, JSON.stringify(changed));
    const neutral = await prepareCaptureField({ vehicleId, manifestPath: path, cacheDirectory,
      resourceDirectory: '/does-not-exist', registryPath: '/does-not-exist' });
    assert.equal(neutral.marked, 0);
    for (const key of ['texels', 'surfaceTexels', 'margins', 'frame']) assert.equal(neutral[key], null);
    assert.equal(neutral.provenance.historical.sourceRecord, null);
  });
  await t.test('corrupt original pack is rejected even before a cached result can be read', async () => {
    const path = join(directory, 'resources');
    await mkdir(path);
    await writeFile(join(path, target.collisionPack ?? target.pack), new Uint8Array([0]));
    await assert.rejects(prepareCaptureField({ ...options, resourceDirectory: path }), /Original collision pack: SHA-256 mismatch/);
  });
  await t.test('changed parameters fail registry SHA validation', async () => {
    const path = join(directory, 'parameters');
    await mkdir(path);
    await writeFile(join(path, `${vehicleId}.json`), '{}');
    await assert.rejects(prepareCaptureField({ ...options, parametersDirectory: path }), /Current parameters: SHA-256 mismatch/);
  });
  await t.test('cancellation and non-private caches fail explicitly', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(prepareCaptureField({ ...options, signal: controller.signal }), { name: 'AbortError' });
    await assert.rejects(prepareCaptureField({ ...options, cacheDirectory: join(root, 'public/cache') }), /ignored artifacts/);
  });
});
