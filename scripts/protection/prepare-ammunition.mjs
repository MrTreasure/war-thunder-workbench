import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { buildTungstenPenetrationTable } from '../../previews/protection-result/ballistics.mjs';
import { compileSlopePreset, compileRicochetPreset } from '../../previews/protection-result/slope.mjs';
import { selectTracePattern } from '../../previews/protection-result/trace-pattern.mjs';
import { compileShellDamage, compileFragmentPreview } from './compile-damage-parameters.mjs';
const archive = process.env.WT_AMMO_ARCHIVE ?? 'artifacts/private-native-browser/aces.vromfs.bin';
const cli = process.env.WT_UNPACK ?? 'wt-unpack';
const cache = new Map();
function extract(path) {
  path = path.toLowerCase();
  if (cache.has(path)) return cache.get(path);
  const r = spawnSync(cli, ['cat', '--blk', 'json', `${archive}:${path}`], {encoding:'utf8',maxBuffer:32*1024*1024});
  if (r.status !== 0) throw Error(`${path}: ${r.stderr || r.error}`);
  const value = JSON.parse(r.stdout); cache.set(path,value); return value;
}
const read = async p => JSON.parse(await readFile(p,'utf8'));
const catalog = await read('data/protection-attackers.json');
const details = await read('data/vehicle-details.json');
const display = await read('data/ground-combat-display.json');
const archiveBytes = await readFile(archive);
const archiveSha256 = createHash('sha256').update(archiveBytes).digest('hex');
const manifest = await read('artifacts/private-native-browser/cdn-files.json');
const pinnedArchive = manifest.files.find(f => f.path === 'aces.vromfs.bin');
if (archiveBytes.length !== pinnedArchive.size || createHash('sha1').update(archiveBytes).digest('hex') !== pinnedArchive.sha1) throw Error('Ammunition archive does not match official manifest');
const damage = extract('config/damagemodel.blk');
const damageModelSha256 = createHash('sha256').update(JSON.stringify(damage)).digest('hex');
const slopes = extract('gamedata/damage_model/slope_effect.blk');
const normalize = s => s.toLowerCase().replace(/^\d+[_.]?\d*mm[_ ]*/, '').replace(/[^a-z0-9]/g,'');
const compile = (fn, value) => { try { return value ? fn(value) : null; } catch { return null; } };
const shells = new Map();
const failures = [];
for (const vehicle of catalog.vehicles) {
  // Wiki weapon-1 is the main weapon; machinegun belts are deliberately excluded.
  const wiki = details.vehicles[vehicle.id]?.performance?.groundCombat?.weapons?.[0];
  vehicle.shells = [];
  let unit, weapon, path;
  try {
    unit = extract(`gamedata/units/tankmodels/${vehicle.id}.blk`);
    const weapons = unit.commonWeapons?.Weapon;
    const main = (Array.isArray(weapons) ? weapons : [weapons]).find(w => w?.trigger === 'gunner0');
    if (!main?.blk) throw Error('No main weapon');
    path = main.blk.toLowerCase(); weapon = extract(path);
  } catch (e) { failures.push({vehicleId:vehicle.id,reason:e.message}); }
  const native = weapon ? Object.entries(weapon).flatMap(([preset,value]) => {
    const bullet = preset === 'bullet' ? value : value?.bullet;
    if (!bullet?.bulletName || Array.isArray(bullet)) return [];
    if (preset !== 'bullet' && !Object.hasOwn(unit.modifications ?? {},preset)) return [];
    if (preset === 'bullet' && weapon.notUseDefaultBulletInGui) return [];
    return [{preset,bullet}];
  }) : [];
  const seen = new Set();
  for (const item of wiki?.shells ?? []) {
    if (item.beltFilling || item.name === 'Default') continue;
    const matches = native.filter(({bullet}) => normalize(bullet.bulletName) === normalize(item.name));
    const exact = matches.length === 1 ? matches[0] : null;
    const id = exact ? `${exact.bullet.bulletName}@${createHash("sha256").update(JSON.stringify({path,bullet:exact.bullet,penetration:item.penetration})).digest("hex").slice(0,16)}` : `${vehicle.id}:${wiki.id}:${item.id}`;
    if (seen.has(id)) continue; seen.add(id);
    let engineId = null, support = 'display-only';
    if (exact) {
      const b = exact.bullet;
      const shell = {id,type:b.bulletType,maxDistance:b.maxDistance,muzzleSpeed:b.speed,mass:b.mass,
        damageCaliber:b.damageCaliber ?? b.caliber,ballisticCaliber:b.ballisticCaliber ?? b.caliber,
        Cx:b.Cx,ballisticModel:b.ballisticsModel ?? (b.dynamicKv ? 'DYNAMIC_KV':'DEFAULT'),
        penetrationTable:Object.values(b.armorpower ?? {}).map(([p,d])=>[d,p]).sort((a,b)=>a[0]-b[0]),
        compiledSlope: compile(compileSlopePreset, b.ballistics?.slopeEffect?.table ?? slopes[b.slopeEffectPreset]),
        compiledRicochet:compile(compileRicochetPreset, damage.ricochetPresets[b.ricochetPreset]),
        compiledTracePattern:selectTracePattern(b.damageCaliber ?? b.caliber,b.tracePattern,Object.values(damage.traceStrategy)),
        caliber:b.caliber,fragmentPreview:null,source:{path,preset:exact.preset},nativeParameters:{bulletName:b.bulletName,bulletType:b.bulletType,kinetic:b.damage?.kinetic,explosiveType:b.explosiveType,explosiveMass:b.explosiveMass,fuseDelayDist:b.fuseDelayDist,explodeTreshold:b.explodeTreshold,cumulativeDamage:b.cumulativeDamage}};
      shell.damageModel = compileShellDamage(b, damage, {archiveSha256,damageModelSha256,path,preset:exact.preset});
      shell.fragmentPreview = compileFragmentPreview(shell.damageModel);
      if (!shell.penetrationTable.length && b.damage?.kinetic?.lanzOdermattMaterial==='tungsten' && shell.ballisticModel==='DEFAULT') {
        shell.penetrationTable=buildTungstenPenetrationTable({...shell,workingLengthMm:b.damage.kinetic.lanzOdermattWorkingLength,densityKgM3:b.damage.kinetic.lanzOdermattDensity,damageCaliberMm:Math.fround(shell.damageCaliber*1000)},damage.penetrationDistances.dist);
      }
      const kinetic = /^(ap|aphe|apcbc|apbc|apc|apcr|apds|apfsds)/.test(shell.type);
      // Wiki's round-specific 0 degree distance table supplements formula branches
      // that are not yet reproduced. Keep its verified range and provenance.
      shell.penetrationBasis = shell.penetrationTable.length ? 'native-projectile' : 'unknown';
      if (kinetic && !shell.penetrationTable.length) {
        const table = (item.penetration ?? []).filter(p => Number.isFinite(p.mm) && p.mm > 0 && Number.isFinite(p.distanceM)).map(p=>[p.distanceM,p.mm]).sort((a,b)=>a[0]-b[0]);
        if (table.length > 1) {
          shell.penetrationTable=table; shell.maxDistance=Math.min(shell.maxDistance,table.at(-1)[0]);
          shell.penetrationBasis='wiki-round-normal-incidence-table';
          shell.source.wikiUrl=vehicle.source; shell.source.checkedAt=vehicle.checkedAt;
        }
      }
      if (kinetic && shell.penetrationTable.length && shell.compiledSlope) {
        engineId=id; support='kinetic-path-only'; shells.set(id,shell);
      }
      vehicle.shells.push({...item,type:display.shellTypes[item.type] ?? item.type,rawType:item.type,id:`${wiki.id}:${item.id}`,weapon:wiki.name,engineId,support,nativeId:b.bulletName,damageSupport:engineId ? shell.damageModel.mechanism : 'unsupported',damageMissing:shell.damageModel.missing,nativeParameters:{bulletType:b.bulletType,speed:b.speed,mass:b.mass,caliber:b.caliber,explosiveType:b.explosiveType,explosiveMass:b.explosiveMass,fuseDelayDist:b.fuseDelayDist,explodeTreshold:b.explodeTreshold,cumulativeDamage:b.cumulativeDamage}});
    } else vehicle.shells.push({...item,type:display.shellTypes[item.type] ?? item.type,rawType:item.type,id:`${wiki.id}:${item.id}`,weapon:wiki.name,engineId,support});
  }
}
await writeFile('data/protection-ammunition.json',JSON.stringify({schema:1,archiveSha256,damageModelSha256,shells:[...shells.values()]},null,2)+'\n');
await writeFile('data/protection-attackers.json',JSON.stringify(catalog,null,2)+'\n');
const coverage = {mechanisms:{},missing:{},fragmentPresets:{}};
for (const s of shells.values()) {
  const m=s.damageModel; coverage.mechanisms[m.mechanism]=(coverage.mechanisms[m.mechanism]??0)+1;
  for (const key of m.missing) coverage.missing[key]=(coverage.missing[key]??0)+1;
  if(m.fragments) coverage.fragmentPresets[m.fragments.preset]=(coverage.fragmentPresets[m.fragments.preset]??0)+1;
}
console.log(JSON.stringify({archiveSha256,damageModelSha256,coverage,vehicles:catalog.vehicles.length,computed:shells.size,failures},null,2));
