import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Parse help before importing the compiler or reading any input.
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node scripts/protection/augment-target-damage.mjs [--check]\nOffline native damage augmentation. --check validates and reports without writes.\nWT_UNPACK selects the installed CLI; WT_AMMO_ARCHIVE selects the pinned archive.\nChecks all current parameter hashes before computing any output. Keeps parameterResource unchanged.');
  process.exit(0);
}
if (args.some(arg => arg !== '--check')) throw Error('Unknown argument; use --help');
const { augmentTargetDamage, compileShellDamage } = await import('./compile-damage-parameters.mjs');
const root = fileURLToPath(new URL('../../', import.meta.url));
const archive = resolve(process.env.WT_AMMO_ARCHIVE ?? join(root,'artifacts/private-native-browser/aces.vromfs.bin'));
const cli = process.env.WT_UNPACK ?? 'wt-unpack';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = value => Buffer.from(JSON.stringify(value));
const hashObject = value => sha(jsonBytes(value));
const read = async path => JSON.parse(await readFile(path));
function requireEqual(a,b,label) { if (a !== b) throw Error(`Source guard failed: ${label}: ${a} != ${b}`); }
const paths = {
  registry:join(root,'data/protection-native-registry.json'),
  targets:join(root,'data/generated/protection-targets'),
  analysis:join(root,'data/protection-analysis.json'),
  private:join(root,'artifacts/private-protection-analysis'),
};
const [registryBytes,analysisBytes,archiveBytes,manifestBytes,compilerBytes] = await Promise.all([
  readFile(paths.registry),readFile(paths.analysis),readFile(archive),
  readFile(join(root,'artifacts/private-native-browser/cdn-files.json')),
  readFile(new URL('./compile-damage-parameters.mjs',import.meta.url)),
]);
const registry=JSON.parse(registryBytes), analysis=JSON.parse(analysisBytes), manifest=JSON.parse(manifestBytes);
const pinned=manifest.files.find(f=>f.path==='aces.vromfs.bin');
requireEqual(archiveBytes.length,pinned.size,'archive bytes');
requireEqual(createHash('sha1').update(archiveBytes).digest('hex'),pinned.sha1,'manifest archive SHA-1');
const archiveSha256=sha(archiveBytes);
requireEqual(archiveSha256,'0ed24a1c1d0b0dd3dfb57aeb8aa4f2cf19430e9305cd6db6ccdb00e8e59d376a','verified archive SHA-256');
requireEqual(registry.version,manifest.version,'registry version');
const cache=new Map();
function extract(path) {
  if (cache.has(path)) return cache.get(path);
  const r=spawnSync(cli,['cat','--blk','json',`${archive}:${path}`],{encoding:'utf8',maxBuffer:32*1024*1024});
  if(r.status !== 0) throw Error(`Extraction failed: ${path}: ${r.stderr || r.error}`);
  const value=JSON.parse(r.stdout);cache.set(path,value);return value;
}
const damageModelPath='config/damagemodel.blk', typesPath='gamedata/damage_model/damage_types.blk';
const weaponPath='gamedata/weapons/groundmodels_weapons/120mm_rheinmetall_l44_user_cannon.blk';
const damageModel=extract(damageModelPath), damageTypes=extract(typesPath), nativeWeapon=extract(weaponPath);
if(!Number.isFinite(damageModel.damageToHpRicochetThreshold)) throw Error('Missing stopped-damage threshold');
const damageModelSha256=hashObject(damageModel), damageTypesSha256=hashObject(damageTypes), weaponSha256=hashObject(nativeWeapon);
const targetsManifestPath=join(paths.targets,'manifest.json');
const targetsManifestBytes=await readFile(targetsManifestPath), targetsManifest=JSON.parse(targetsManifestBytes);
const inputs=[];
const auditNames=new Set();
// Complete preflight: every target must match registry and directory manifest before writes.
for (const [id,entry] of Object.entries(registry.targets)) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Invalid target id');
  const path=join(paths.targets,`${id}.json`), bytes=await readFile(path), data=JSON.parse(bytes);
  requireEqual(sha(bytes),entry.dataSha256,`${id} registry SHA-256`);
  requireEqual(bytes.length,entry.dataBytes,`${id} registry bytes`);
  requireEqual(data.vehicleId,id,`${id} vehicle identity`);
  const index=targetsManifest.vehicles.filter(v=>v.id===id);
  requireEqual(index.length,1,`${id} manifest identity`);
  requireEqual(index[0].sha256,entry.dataSha256,`${id} directory manifest SHA-256`);
  const auditPath=join(paths.targets,`${id}.audit.json`), audit=await read(auditPath);
  auditNames.add(`${id}.audit.json`);
  const unitPath=`gamedata/units/tankmodels/${id}.blk`,unit=extract(unitPath);
  requireEqual(unit.model,entry.model,`${id} unit model`);
  for(const [name,value] of [['leopard-unit.json',unit],['damage-model.json',damageModel],['damage-types.json',damageTypes],['weapon.json',nativeWeapon]]) {
    requireEqual(hashObject(value),audit.sources[name]?.sha256,`${id} audit ${name}`);
    requireEqual(jsonBytes(value).length,audit.sources[name]?.bytes,`${id} audit bytes ${name}`);
    requireEqual(data.provenance.sources[name]?.sha256,audit.sources[name]?.sha256,`${id} provenance ${name}`);
  }
  inputs.push({id,path,bytes,data,unit,unitPath});
}
const names=await readdir(paths.targets);
const unexpected=names.filter(n=>n.endsWith('.json') && n!=='manifest.json' && !auditNames.has(n) && !registry.targets[n.slice(0,-5)]);
if(unexpected.length) throw Error(`Unregistered input files: ${unexpected.join(', ')}`);
requireEqual(targetsManifest.vehicles.length,inputs.length,'directory manifest count');
// The baseline fixture is formatted JSON: verify its original byte hashes and canonical equality to archive.
const privateAudit=await read(join(paths.private,'audit.json'));
for(const [name,value] of [['leopard-unit.json',extract(`gamedata/units/tankmodels/${analysis.vehicleId}.blk`)],['weapon.json',nativeWeapon],['damage-model.json',damageModel],['damage-types.json',damageTypes]]) {
  const bytes=await readFile(join(paths.private,name)),source=privateAudit.sources[name];
  requireEqual(sha(bytes),source?.sha256,`analysis private ${name}`);
  requireEqual(bytes.length,source?.bytes,`analysis private bytes ${name}`);
  requireEqual(analysis.provenance.sources[name]?.sha256,source.sha256,`analysis provenance ${name}`);
  requireEqual(hashObject(JSON.parse(bytes)),hashObject(value),`analysis archive equivalence ${name}`);
}
function freshSummary() { return {targets:0,parts:0,hpKnown:0,secondaryShatterKnown:0,partsWithEffects:0,effectHits:0,effectKills:0,effectConfigurationUnknown:0,ammoStorageMapped:0,fatalExplosion:{true:0,false:0,unknown:0},missing:{},hpChanges:0,hpBecameUnknown:0,hpBecameKnown:0,hpChangeSamples:[],shells:0}; }
const report={archiveSha256,damageModelSha256,damageTypesSha256,version:manifest.version,files:{json:names.filter(n=>n.endsWith('.json')).length,targets:inputs.length,audits:auditNames.size,manifest:1},registered:freshSummary(),analysis:freshSummary()};
function augment(data,unit,unitPath,summary) {
  const out=augmentTargetDamage(data,unit,damageModel,damageTypes);
  out.damageModel={damageTypes:structuredClone(damageTypes),stoppedDamageThreshold:damageModel.damageToHpRicochetThreshold};
  out.provenance={...out.provenance,damageParameters:{kind:'verified-local-client-archive',version:manifest.version,
    archiveSha256,archiveSha1:pinned.sha1,archiveBytes:archiveBytes.length,manifestSha256:manifest.manifestSha256,
    manifestFileSha256:sha(manifestBytes),damageModelPath,damageModelSha256,damageTypesPath:typesPath,damageTypesSha256,
    unitPath,unitSha256:hashObject(unit),weaponPath,weaponSha256,compilerSha256:sha(compilerBytes),
    configHashEncoding:'JSON.stringify(decoded-native-json)',fullClientParityVerified:false}};
  out.shells=data.shells.map(shell=>{
    const bullet=nativeWeapon[shell.preset]?.bullet;
    if(bullet?.bulletName!==shell.id) throw Error(`Shell fixture mismatch: ${data.vehicleId}/${shell.id}`);
    return {...shell,damageModel:compileShellDamage(bullet,damageModel,{archiveSha256,damageModelSha256,path:weaponPath,preset:shell.preset,version:manifest.version})};
  });
  requireEqual(hashObject(out.collision??null),hashObject(data.collision??null),'collision preservation');
  summary.targets++;summary.shells+=out.shells.length;
  for (const [name,p] of Object.entries(out.parts)) {
    summary.parts++;if(p.baseHp!==null)summary.hpKnown++;if(p.secondaryShatter)summary.secondaryShatterKnown++;
    if(p.damageEffects.hits.length || p.damageEffects.kills.length)summary.partsWithEffects++;
    summary.effectHits+=p.damageEffects.hits.length;summary.effectKills+=p.damageEffects.kills.length;
    if(p.damageEffects.missing.length)summary.effectConfigurationUnknown++;
    if(p.ammoStorage.configurationPath)summary.ammoStorageMapped++;
    summary.fatalExplosion[p.ammoStorage.fatalExplosion===null?'unknown':String(p.ammoStorage.fatalExplosion)]++;
    for(const m of p.damageParameterMissing)summary.missing[m]=(summary.missing[m]??0)+1;
    const old=data.parts[name].baseHp;
    if(old!==p.baseHp){summary.hpChanges++;if(p.baseHp===null)summary.hpBecameUnknown++;if(old==null&&p.baseHp!==null)summary.hpBecameKnown++;
      if(summary.hpChangeSamples.length<16)summary.hpChangeSamples.push({vehicleId:data.vehicleId,part:name,before:old??null,after:p.baseHp,source:p.hpSource});}
  }
  return out;
}
const outputs=inputs.map(input=>({...input,out:augment(input.data,input.unit,input.unitPath,report.registered)}));
const analysisOut=augment(analysis,extract(`gamedata/units/tankmodels/${analysis.vehicleId}.blk`),`gamedata/units/tankmodels/${analysis.vehicleId}.blk`,report.analysis);
for(const input of outputs) {
  input.outputBytes=Buffer.from(JSON.stringify(input.out)+'\n');
  registry.targets[input.id].dataSha256=sha(input.outputBytes);
  registry.targets[input.id].dataBytes=input.outputBytes.length;
  targetsManifest.vehicles.find(v=>v.id===input.id).sha256=sha(input.outputBytes);
}
report.changedTargets=outputs.filter(i=>!i.outputBytes.equals(i.bytes)).length;
report.analysisChanged=!Buffer.from(JSON.stringify(analysisOut)+'\n').equals(analysisBytes);
if(!args.includes('--check')) {
  // Reject concurrent input updates before committing the prepared batch.
  requireEqual(sha(await readFile(new URL('./compile-damage-parameters.mjs',import.meta.url))),sha(compilerBytes),'compiler unchanged before write');
  requireEqual(sha(await readFile(paths.registry)),sha(registryBytes),'registry unchanged before write');
  requireEqual(sha(await readFile(paths.analysis)),sha(analysisBytes),'analysis unchanged before write');
  requireEqual(sha(await readFile(targetsManifestPath)),sha(targetsManifestBytes),'directory manifest unchanged before write');
  for(const input of outputs)requireEqual(sha(await readFile(input.path)),sha(input.bytes),`${input.id} unchanged before write`);
  for(const input of outputs)if(!input.outputBytes.equals(input.bytes))await writeFile(input.path,input.outputBytes);
  await writeFile(paths.analysis,JSON.stringify(analysisOut)+'\n');
  await writeFile(targetsManifestPath,JSON.stringify(targetsManifest));
  await writeFile(paths.registry,JSON.stringify(registry,null,2)+'\n');
}
console.log(JSON.stringify({mode:args.includes('--check')?'check':'write',...report},null,2));
