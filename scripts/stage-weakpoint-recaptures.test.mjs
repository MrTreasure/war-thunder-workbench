import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { captureFile, capturePortraitViews, siteCaptureViews } from '../docs/tank-weakpoints-preview/site-captures.mjs';
import { stageWeakpointRecaptures } from './stage-weakpoint-recaptures.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const id = 'ussr_t_80ud', verifiedId = 'cn_ztz_88a';
// Minimal parser fixtures, not rendered images or visual acceptance evidence.
function webp(width = 1536, height = 1152, tag = 0) {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF'); bytes.writeUInt32LE(22, 4); bytes.write('WEBPVP8X', 8);
  bytes.writeUInt32LE(10, 16); bytes[20] = tag;
  bytes.writeUIntLE(width - 1, 24, 3); bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}
async function fixture(t) {
  const parent = resolve(import.meta.dirname, '../artifacts/private-native-browser');
  await mkdir(parent, { recursive: true });
  const project = await mkdtemp(join(parent, 'stage-dual-test-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const input = join(project, 'input'), gameProof = join(project, 'game'), stageDirectory = join(project, 'stage');
  for (const directory of ['data', 'input/assets', 'game/source', 'game/assets', 'stage']) await mkdir(join(project, directory), { recursive: true });
  const png = Buffer.from('unchanged verified original');
  const display = webp(1641, 1377);
  const gameFile = `weakpoints-${verifiedId}-game-frontal.${sha(display).slice(0, 16)}.webp`;
  const json = (path, data) => writeFile(path, JSON.stringify(data));
  await json(join(project, 'data/tank-weakpoints-samples.json'), { models: [{ id }, { id: verifiedId }] });
  await json(join(project, 'data/weakpoint-game-captures.json'), { captures: [{ vehicleId: verifiedId,
    source: { sha256: sha(png), bytes: png.length },
    display: { file: gameFile, sha256: sha(display), bytes: display.length, width: 1641, height: 1377 },
    conditions: { attacker: 'T-62M-1', shell: '3BM21', shellType: 'APFSDS', distanceM: 500 } }] });
  await writeFile(join(gameProof, 'source', `${verifiedId}.png`), png);
  await writeFile(join(gameProof, 'assets', gameFile), display);
  const images = [];
  for (const [view, tag] of [['front', 0], ['oblique', 1]]) {
    const body = webp(1536, 1152, tag), file = captureFile(id, 'distribution', sha(body), view);
    await writeFile(join(input, 'assets', file), body);
    images.push({ view, image: `assets/${file}`, sha256: sha(body), bytes: body.length, width: 1536, height: 1152 });
  }
  const fieldHash = sha('same binary field for both views');
  const version = sha('current capture pipeline');
  const item = { vehicleId: id, role: 'distribution', renderer: 'current-native-materials-and-lighting',
    captureVersion: version,
    ...images[0], views: images, marked: 2, samplesSha256: fieldHash,
    sourceRecord: { imageSHA256: fieldHash, datasetSHA256: sha('current parameters'), ammoSHA256: sha('current ammo'),
      engineSourceSHA256: sha('current engine'), sampling: { criterion: 'armor' },
      attacker: { id: 'attacker', name: 'Attacker', source: 'https://wiki.warthunder.com/unit/attacker' },
      ammo: { id: 'round', name: 'Round', type: 'APFSDS', distanceM: 500, penetrationMm: 500 } } };
  delete item.view;
  const manifest = { version, failures: {}, portraits: { [id]: item } };
  const save = () => json(join(input, 'manifest.json'), manifest);
  await save();
  return { project, input, gameProof, stageDirectory, manifest, item, save, gameFile };
}

test('prepare/stage publishes both views, retains old hashes and leaves verified proof unchanged', async t => {
  const f = await fixture(t);
  const result = await stageWeakpointRecaptures({ ...f, mode: '--prepare' });
  assert.equal(result.captures, 3);
  const views = await siteCaptureViews(f.project);
  assert.equal(views[id].views.length, 2);
  assert.equal(views[id].image, views[id].views[0].image);
  assert(views[id].views[1].image.includes('-oblique.'));
  assert.equal(views[verifiedId].kind, 'game-capture');
  assert.equal(views[verifiedId].views, undefined);
  assert(views[verifiedId].image.endsWith(f.gameFile));
  const registry = JSON.parse(await readFile(join(f.project, 'data/weakpoint-site-captures.json')));
  assert.equal(registry.schema, 1);
  assert.deepEqual(registry.portraits[id].sourceRecord, { datasetSHA256: f.item.sourceRecord.datasetSHA256,
    imageSHA256: f.item.samplesSha256, sampling: { criterion: 'armor', projection: 'fixed-frontal' } });
  assert.equal(registry.portraits[id].scope, 'armor');
  assert.equal(views[id].sourceRecord, undefined);
  assert.equal(views[id].scope, 'armor');
  const oldPath = join(f.stageDirectory, 'weakpoints-old.0123456789abcdef.webp');
  await writeFile(oldPath, 'old hash retained');
  await stageWeakpointRecaptures({ ...f, mode: '--stage' });
  assert.equal(await readFile(oldPath, 'utf8'), 'old hash retained');
  for (const image of f.item.views) assert.equal(sha(await readFile(join(f.stageDirectory, image.image.slice(7)))), image.sha256);
  assert.equal(sha(await readFile(join(f.stageDirectory, f.gameFile))), sha(webp(1641, 1377)));
  await writeFile(join(f.stageDirectory, f.item.image.slice(7)), 'immutable collision');
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--stage' }), /Immutable file collision/);
});

test('legacy single-image registry and batches remain valid', async t => {
  const f = await fixture(t);
  delete f.item.views;
  delete f.item.captureVersion;
  delete f.manifest.version;
  delete f.item.sourceRecord.sampling;
  delete f.item.sourceRecord.datasetSHA256;
  await f.save();
  assert.equal((await stageWeakpointRecaptures({ ...f, mode: '--prepare' })).captures, 2);
  assert.equal((await siteCaptureViews(f.project))[id].views, undefined);
  await stageWeakpointRecaptures({ ...f, mode: '--stage' });
});

test('complete dual-view batch rejects stale or missing capture versions in prepare and stage', async t => {
  const f = await fixture(t);
  await stageWeakpointRecaptures({ ...f, mode: '--prepare' });
  const registryPath = join(f.project, 'data/weakpoint-site-captures.json');
  const registry = await readFile(registryPath, 'utf8');
  const version = f.manifest.version;
  for (const [batchVersion, captureVersion] of [
    [sha('resumed renderer version'), version],
    [version, undefined],
    [undefined, version],
    [undefined, undefined],
    ['', ''],
  ]) {
    f.manifest.version = batchVersion;
    f.item.captureVersion = captureVersion;
    await f.save();
    for (const mode of ['--prepare', '--stage'])
      await assert.rejects(stageWeakpointRecaptures({ ...f, mode }), /Capture version differs from batch: ussr_t_80ud/);
    assert.equal(await readFile(registryPath, 'utf8'), registry);
  }
});

test('dual-view validation rejects incomplete views, per-view conditions and mismatched front identity', async t => {
  const f = await fixture(t);
  for (const mutate of [
    item => item.views.pop(),
    item => { item.views[1].view = 'front'; },
    item => { item.views[1].samplesSha256 = sha('different field'); },
    item => { item.views[1].conditions = { distanceM: 100 }; },
    item => { item.views[1].image = '../outside.webp'; },
    item => { item.views[1].width = 2048; },
    item => { item.views[0].bytes++; },
  ]) {
    const item = structuredClone(f.item);
    mutate(item);
    assert.throws(() => capturePortraitViews(id, item), /capture|Front/);
  }
});

test('stage verifies oblique bytes and actual dimensions before writing registry', async t => {
  const f = await fixture(t), image = f.item.views[1];
  await writeFile(join(f.input, image.image), 'tampered');
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /Capture bytes differ/);
  const wrong = webp(800, 600, 1);
  image.sha256 = sha(wrong); image.bytes = wrong.length;
  image.image = `assets/${captureFile(id, 'distribution', image.sha256, 'oblique')}`;
  await writeFile(join(f.input, image.image), wrong);
  await f.save();
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /view dimensions differ/);
  await assert.rejects(readFile(join(f.project, 'data/weakpoint-site-captures.json')), { code: 'ENOENT' });
});

test('new distribution requires armor criterion and field identity; verified capture cannot be replaced', async t => {
  const f = await fixture(t);
  f.item.sourceRecord.sampling.criterion = 'path';
  await f.save();
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /armor sampling provenance/);
  f.item.sourceRecord.sampling.criterion = 'armor';
  f.item.sourceRecord.imageSHA256 = sha('other field');
  await f.save();
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /sample identity/);
  delete f.manifest.portraits[id];
  f.manifest.portraits[verifiedId] = { ...f.item, vehicleId: verifiedId };
  await f.save();
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /replaces game evidence/);
});

test('neutral dual views carry no field, ammo, or color marks', async t => {
  const f = await fixture(t);
  f.item.role = 'neutral-exterior'; f.item.marked = 0; f.item.sourceRecord = null; f.item.samplesSha256 = null;
  for (const image of f.item.views) {
    const bytes = await readFile(join(f.input, image.image));
    image.image = `assets/${captureFile(id, f.item.role, image.sha256, image.view)}`;
    await writeFile(join(f.input, image.image), bytes);
  }
  f.item.image = f.item.views[0].image;
  await f.save();
  await stageWeakpointRecaptures({ ...f, mode: '--prepare' });
  const view = (await siteCaptureViews(f.project))[id];
  assert.equal(view.marked, 0); assert.equal(view.ammo, undefined); assert.equal(view.views.length, 2);
  f.item.marked = 1;
  await f.save();
  await assert.rejects(stageWeakpointRecaptures({ ...f, mode: '--prepare' }), /Exterior cannot contain/);
});


test('page build requires the reviewed registry instead of silently using legacy portraits', async t => {
  const f = await fixture(t);
  await assert.rejects(siteCaptureViews(f.project), { code: 'ENOENT' });
  await stageWeakpointRecaptures({ ...f, mode: '--prepare' });
  assert.equal(Object.keys(await siteCaptureViews(f.project)).length, 2);
});
