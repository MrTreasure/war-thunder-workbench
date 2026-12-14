import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {awardIconKey,renderAwardIcon,stageAwardIcons} from './award-icons.mjs';

const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const atlasSha256 = 'a'.repeat(64);
const configSha256 = 'b'.repeat(64);
const background = 'streaks_defender_bg.avif';
const rescue = 'streaks_global_shadow_assassin_3_5_7.avif';
const ground = 'streaks_heroic_bomber.avif';
const layersFor = file=>[{file:background,box:[5,5,90,90]},{file,box:[21,10,58,58]}];
const fixtureBytes = index=>Buffer.from(`\0\0\0\x20ftypavif\0\0\0\0avifmif1miafMA1A${index}`);

async function fixture(context,{missing,invalid,corrupt}={}) {
  const privateRoot = await mkdtemp(join(tmpdir(),'replay-award-test-'));
  context.after(()=>rm(privateRoot,{recursive:true,force:true}));
  const directory = join(privateRoot,'award-icons');
  await mkdir(directory);
  const files = {};
  for (const [index,file] of [background,rescue,ground].entries()) {
    const bytes = fixtureBytes(index);
    files[file] = {bytes:bytes.length,sha256:sha(bytes)};
    if (file !== missing) await writeFile(join(directory,file),file === corrupt ? fixtureBytes(9) : bytes);
  }
  const awards = {defender_tank:layersFor(rescue),defender_ground:layersFor(ground)};
  if (invalid) invalid(awards);
  await writeFile(join(directory,'evidence.json'),JSON.stringify({schema:1,atlasSha256,configSha256,awards,files}));
  const staged = [];
  const options = {privateRoot,icons:{},iconProof:{},put:async(name,extension,bytes)=>{
    staged.push(name);
    return `../assets/replay-${name}.${sha(bytes).slice(0,16)}.${extension}`;
  }};
  return {options,staged,files};
}

test('resolves exact reward keys without guessing among double-strike styles',()=>{
  assert.equal(awardIconKey({kind:'award',award:'global_avenge_friendly'}),'global_avenge_friendly');
  assert.equal(awardIconKey({kind:'award',award:'defender_tank',count:2}),'defender_tank');
  assert.equal(awardIconKey({kind:'double',awardKey:'double_kill_ground'}),'double_kill_ground');
  assert.equal(awardIconKey({kind:'double',awardKey:'double_kill_air'}),'double_kill_air');
  assert.equal(awardIconKey({kind:'double',awardKey:'multi_kill_air'}),'multi_kill_air');
  assert.equal(awardIconKey({kind:'multi',count:3}),'multi_kill_air');
  assert.equal(awardIconKey({kind:'multi',count:2}),null);
  assert.equal(awardIconKey({kind:'multi',count:3,awardKey:'multi_kill_ship'}),null);
  assert.equal(awardIconKey({kind:'award',award:'constructor'}),null);
  assert.equal(awardIconKey({kind:'double',award:'double_kill_air'}),null);
  assert.equal(awardIconKey({kind:'double'}),null);
  assert.equal(awardIconKey({kind:'kill',award:'defender_tank'}),null);
});

test('missing evidence and untrusted browser URLs leave the existing text alone',async context=>{
  const privateRoot = await mkdtemp(join(tmpdir(),'replay-award-test-'));
  context.after(()=>rm(privateRoot,{recursive:true,force:true}));
  assert.deepEqual(await stageAwardIcons({privateRoot,put:()=>assert.fail('staged an unverified asset'),icons:{},iconProof:{}}),{});
  const event = {kind:'award',award:'defender_tank'};
  assert.equal(renderAwardIcon(event,undefined,'战车救星'),null);
  assert.equal(renderAwardIcon(event,{defender_tank:[{src:'https://example.test/unverified.avif'}]},'战车救星'),null);
  assert.equal(renderAwardIcon(event,Object.create({defender_tank:[]}), '战车救星'),null);
});

test('stages unique AVIF bytes with native layer ordering and private provenance',async context=>{
  const {options,staged,files} = await fixture(context);
  const awards = await stageAwardIcons(options);
  const name = `award-${background.slice(0,-5)}`;
  assert.equal(staged.length,3);
  assert.equal(awards.defender_tank[0].src,options.icons[name]);
  assert.deepEqual(awards.defender_tank.map(({box})=>box),[[5,5,90,90],[21,10,58,58]]);
  assert.equal(awards.defender_ground[0].src,awards.defender_tank[0].src);
  assert.notEqual(awards.defender_ground[1].src,awards.defender_tank[1].src);
  assert.deepEqual(options.iconProof[name],{path:`gameuiskin/${background}`, ...files[background],archiveSha256:atlasSha256,configSha256});
  assert.deepEqual(Object.keys(awards.defender_tank[0]).sort(),['box','src']);
});

test('omits an entire badge if a native layer is not present',async context=>{
  const {options,staged} = await fixture(context,{missing:rescue});
  const awards = await stageAwardIcons(options);
  assert.deepEqual(Object.keys(awards),['defender_ground']);
  assert.equal(staged.length,2);
});

test('rejects a changed source hash before writing any asset',async context=>{
  const {options,staged} = await fixture(context,{corrupt:rescue});
  await assert.rejects(stageAwardIcons(options),/Invalid native award AVIF/);
  assert.deepEqual(staged,[]);
});

test('rejects paths and coordinates outside the native badge bounds',async context=>{
  for (const invalid of [awards=>{awards.defender_tank[0].file='../bad.avif';},awards=>{awards.defender_tank[1].box=[40,0,70,40];}]) {
    const {options,staged} = await fixture(context,{invalid});
    await assert.rejects(stageAwardIcons(options),/Invalid native award layer/);
    assert.deepEqual(staged,[]);
  }
});
