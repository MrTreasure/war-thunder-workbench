import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const fixtureUrl = new URL('./fixtures/damage-parameters.json', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value));
const unsafeKeys = new Set(['__proto__','prototype','constructor']);
export function readDamageParameterFixture() {
  const fixture = JSON.parse(readFileSync(fixtureUrl));
  assert.equal(fixture.schema,1);
  assert.match(fixture.archive.sha256,/^[a-f0-9]{64}$/);
  const data = {}, destinations = new Set();
  for (const excerpt of fixture.excerpts) {
    assert.ok(fixture.sources[excerpt.sourceId], 'Unknown excerpt source');
    assert.match(fixture.sources[excerpt.sourceId].decodedSha256,/^[a-f0-9]{64}$/);
    assert.equal(sha(encode(excerpt.value)),excerpt.sha256,'Excerpt content hash');
    for (const path of [excerpt.sourcePath,excerpt.targetPath]) {
      assert.ok(Array.isArray(path) && path.length>0);
      assert.ok(path.every(k => (typeof k === 'string' && !unsafeKeys.has(k)) || (Number.isInteger(k) && k>=0)));
    }
    const destination=JSON.stringify(excerpt.targetPath);
    assert.ok(!destinations.has(destination),'Duplicate fixture destination');destinations.add(destination);
    let cursor=data;
    excerpt.targetPath.forEach((key,i,path)=> {
      if(i===path.length-1) cursor[key]=structuredClone(excerpt.value);
      else { cursor[key] ??= typeof path[i+1] === 'number' ? [] : {}; cursor=cursor[key]; }
    });
  }
  return {fixture,data};
}

export function verifyDamageParameterFixtureSource() {
  const {fixture} = readDamageParameterFixture();
  const archive = resolve(process.env.WT_AMMO_ARCHIVE ?? fileURLToPath(new URL('../../artifacts/private-native-browser/aces.vromfs.bin',import.meta.url)));
  const archiveBytes=readFileSync(archive);
  assert.equal(archiveBytes.length,fixture.archive.bytes,'Archive byte length');
  assert.equal(sha(archiveBytes),fixture.archive.sha256,'Archive SHA-256');
  assert.equal(createHash('sha1').update(archiveBytes).digest('hex'),fixture.archive.sha1,'Archive SHA-1');
  const manifest=JSON.parse(readFileSync(new URL('../../artifacts/private-native-browser/cdn-files.json',import.meta.url)));
  assert.equal(manifest.version,fixture.archive.version,'Manifest version');
  assert.equal(manifest.manifestSha256,fixture.archive.manifestSha256,'Manifest content identifier');
  const record=manifest.files.find(f=>f.path==='aces.vromfs.bin');
  assert.equal(record.size,archiveBytes.length);assert.equal(record.sha1,fixture.archive.sha1);
  const decoded={};
  for(const [id,source] of Object.entries(fixture.sources)) {
    const result=spawnSync(process.env.WT_UNPACK ?? 'wt-unpack',['cat','--blk','json',`${archive}:${source.path}`],{encoding:'utf8',maxBuffer:32*1024*1024});
    if(result.status!==0)throw Error(`${source.path}: ${result.stderr || result.error}`);
    decoded[id]=JSON.parse(result.stdout);
    assert.equal(sha(encode(decoded[id])),source.decodedSha256,`${id} full decoded source hash`);
    assert.equal(encode(decoded[id]).length,source.decodedBytes,`${id} full decoded source bytes`);
  }
  for(const excerpt of fixture.excerpts) {
    const value=excerpt.sourcePath.reduce((v,key)=>v?.[key],decoded[excerpt.sourceId]);
    assert.deepEqual(value,excerpt.value,`${excerpt.sourceId}/${excerpt.sourcePath.join('/')}`);
  }
  return {status:'passed',archive:fixture.archive,sources:fixture.sources,excerptsVerified:fixture.excerpts.length,
    fixtureSha256:sha(readFileSync(fixtureUrl)),method:'local pinned archive + complete decoded hashes + exact excerpt field comparisons'};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);
  if(args.length===1 && args[0]==='--verify-source') console.log(JSON.stringify(verifyDamageParameterFixtureSource(),null,2));
  else if(!args.length || (args.length===1 && args[0]==='--help')) console.log('Usage: node scripts/protection/verify-damage-parameter-fixture.mjs --verify-source\nVerify the private local archive and every fixture field. WT_UNPACK selects the CLI; WT_AMMO_ARCHIVE selects the archive. Missing/mismatched sources fail, never skip.');
  else throw Error('Unknown arguments; use --help');
}
