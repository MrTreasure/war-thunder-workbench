import { materialForDamageType } from '../../previews/protection-result/materials.mjs';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = v => v == null ? [] : Array.isArray(v) ? v : [v];
const copy = v => v == null ? null : structuredClone(v);
const number = v => Number.isFinite(v) && v >= 0 ? v : null;
const curve = v => Array.isArray(v) && v.length === 4 && v.every(x => number(x) !== null) && v[1] > v[0] ? [[v[0],v[2]],[v[1],v[3]]] : null;
function table(v) {
  const rows = object(v) ? Object.values(v) : v;
  if (!Array.isArray(rows) || !rows.length || !rows.every(p => Array.isArray(p) && p.length === 2 && p.every(x => number(x) !== null))) return null;
  const result = rows.map(p => [...p]).sort((a,b) => a[0]-b[0]);
  return result.every((p,i) => !i || p[0] > result[i-1][0]) ? result : null;
}

// This compiles source parameters, not a projectile-specific damage algorithm.
export function compileShellDamage(bullet, damageModel, source = {}) {
  const b = bullet ?? {}, d = damageModel ?? {}, missing = [];
  const kinetic = /^(ap(?:he(?:bc|cbc)?|cbc|bc|c|cr|ds|fsds)?)(?:_|$)/.test(b.bulletType ?? '');
  const explosive = /^aphe/.test(b.bulletType ?? '') || number(b.explosiveMass) > 0;
  const energyTable = table(d.kineticEnergyToDamage);
  const subcaliberMassTable = table(d.subcaliberDamageMass);
  if (!energyTable) missing.push('kinetic-energy-table');
  const preset = b.secondaryShattersPreset ?? null, p = d.secondaryShatters?.[preset];
  let fragments = null;
  if (object(p)) {
    const sections = Object.entries(p).filter(([key]) => key.startsWith('section')).map(([,v]) => copy(v));
    const remainingPenetration = {
      count: curve(p.residualArmorPenetrationToShatterCountMult),
      penetration: curve(p.residualArmorPenetrationToShatterPenetrationMult),
      damage: curve(p.residualArmorPenetrationToShatterDamageMult),
    };
    const caliberThickness = curve(p.caliberToArmorToShatterCountMult);
    const minShatterAngle = number(d.minSecondaryShatterAngleFromArmor);
    fragments = {preset, sections, remainingPenetration, caliberThickness, minShatterAngle,
      // Alternate mass/countPortion schemas are retained but explicitly incomplete.
      sourcePaths:{remainingPenetration:{count:`config/damagemodel.blk/secondaryShatters/${preset}/residualArmorPenetrationToShatterCountMult`,penetration:`config/damagemodel.blk/secondaryShatters/${preset}/residualArmorPenetrationToShatterPenetrationMult`,damage:`config/damagemodel.blk/secondaryShatters/${preset}/residualArmorPenetrationToShatterDamageMult`},caliberThickness:`config/damagemodel.blk/secondaryShatters/${preset}/caliberToArmorToShatterCountMult`}, parameters: copy(p), source: {path:`config/damagemodel.blk/secondaryShatters/${preset}`, minShatterAngle:'config/damagemodel.blk/minSecondaryShatterAngleFromArmor'}};
    if (!sections.length || sections.some(s => !Array.isArray(s?.angles) || s.angles.length !== 2 || !s.angles.every(a => number(a) !== null) || s.angles[1] < s.angles[0] || !Number.isInteger(s.shatter?.count) || s.shatter.count < 0 || number(s.shatter.distance) === null || !['penetration','damage'].every(k => Array.isArray(s.shatter[k]) && s.shatter[k].length === 2 && s.shatter[k].every(x => number(x) !== null)))) missing.push('fragment-sections-fixed-count');
    for (const [key,v] of Object.entries(remainingPenetration)) if (!v) missing.push(`fragment-remaining-${key}`);
    if (!caliberThickness) missing.push('fragment-caliber-thickness');
    if (minShatterAngle === null) missing.push('fragment-min-angle');
  } else missing.push('fragment-preset');
  if (!kinetic) missing.push('unsupported-mechanism');
  if (number(b.mass) === null) missing.push('projectile-mass');
  if (!(b.damage?.kinetic?.damageType ?? d.defaultKineticDamageProps?.damageType)) missing.push('kinetic-damage-type');
  if (explosive) missing.push('explosive-aftereffect-not-simulated');
  const caliber = number(b.caliber), damageCaliber = number(b.damageCaliber ?? b.caliber), ballisticCaliber = number(b.ballisticCaliber ?? b.caliber);
  if (caliber === null || damageCaliber === null || ballisticCaliber === null) missing.push('projectile-calibers');
  if (damageCaliber !== null && caliber !== null && damageCaliber < caliber && !subcaliberMassTable) missing.push('subcaliber-mass-table');
  return {mechanism:kinetic ? explosive ? 'kinetic-body-only' : 'kinetic' : 'unsupported', energyTable, subcaliberMassTable,
    caliber, damageCaliber, ballisticCaliber, mass:number(b.mass), damageType:b.damage?.kinetic?.damageType ?? d.defaultKineticDamageProps?.damageType ?? null,
    fragments, missing, source:{...source, energyTable:'config/damagemodel.blk/kineticEnergyToDamage', subcaliberMassTable:'config/damagemodel.blk/subcaliberDamageMass'}, nativeDamageVerified:false};
}

export function compileFragmentPreview(model) {
  if (!model.fragments) return null;
  const sections = model.fragments.sections.filter(s => Number.isInteger(s?.shatter?.count));
  return sections.length ? {preset:model.fragments.preset, basis:'source-preset-geometric-illustration',
    sourcePath:`damageModel/secondaryShatters/${model.fragments.preset}`, sections:copy(sections), nativeDamageVerified:false} : null;
}

function definitions(root, name, path = ['DamageParts'], chain = []) {
  if (!object(root)) return [];
  const next = [...chain,{properties:root,path:path.join('/')}];
  return Object.entries(root).flatMap(([key,v]) => !object(v) ? [] : key === name
    ? [[...next,{properties:v,path:[...path,key].join('/')}]]
    : definitions(v,name,[...path,key],next));
}
function inherited(chain, key) {
  const entry = [...chain].reverse().find(e => Object.hasOwn(e.properties,key));
  return entry ? {value:copy(entry.properties[key]),source:`${entry.path}/${key}`} : {value:null,source:null};
}
function effectRecords(unit,name) {
  const records = list(unit.DamageEffects?.part).map((p,i)=>({p,i})).filter(({p}) => list(p?.name).includes(name));
  const normalize = kind => records.flatMap(({p,i}) => list(p[kind]).map((v,j) => ({...copy(v),
    damageType: v.damageType == null ? null : list(v.damageType),
    notDamageType: v.notDamageType == null ? null : list(v.notDamageType),
    damage: v.damage == null ? null : v.damage,
    source:`DamageEffects/part/${i}/${kind}/${j}`})));
  return {hits:normalize('onHit'),kills:normalize('onKill'),source:records.map(({i})=>`DamageEffects/part/${i}`),
    missing:unit.DamageEffects == null ? ['damage-effects-configuration'] : [],
    // Null means absent, not a fabricated zero threshold/probability.
    thresholdField:'damage',probabilityFields:['fire','expl','full_expl']};
}
function ammoStorage(unit,name) {
  const found = [];
  const visit = (v,path,chain) => {
    if (!object(v) && !Array.isArray(v)) return;
    const next = object(v) ? [...chain,{properties:v,path}] : chain;
    for (const [key,child] of Object.entries(v)) {
      if (key === name && object(child)) {
        const result = inherited([...next,{properties:child,path:`${path}/${key}`}],'fatalExplosion');
        found.push({fatalExplosion:typeof result.value === 'boolean' ? result.value : null,source:result.source,configurationPath:`${path}/${key}`});
      } else if (object(child) || Array.isArray(child)) visit(child,`${path}/${key}`,next);
    }
  };
  visit(unit.ammoStowages,'ammoStowages',[]);
  return found.length === 1 ? found[0] : {fatalExplosion:null,source:null,missing:[found.length ? 'ambiguous-ammo-storage' : 'unmapped-ammo-storage']};
}

// Pure, geometry-free augmentation for both prepare and encrypted-target repacking.
export function augmentTargetDamage(data, unit, damageModel, damageTypes) {
  const result = {...data,parts:{}};
  for (const [name,part] of Object.entries(data.parts ?? {})) {
    let candidates = definitions(unit.DamageParts,name);
    const paths = Object.values(part.propertyPaths ?? {}).filter(p => typeof p === 'string');
    candidates = candidates.filter(chain => paths.every(p => chain.some(e => p.startsWith(`${e.path}/`) && !p.slice(e.path.length+1).includes('/'))));
    const chain = candidates.length === 1 ? candidates[0] : null;
    const hp = chain ? inherited(chain,'hp') : {value:null,source:null};
    const secondaryType = damageModel.defaultSecondaryShatterDamageProps?.damageType;
    let secondaryShatter = null;
    if (part.material && secondaryType && damageTypes?.[secondaryType]) secondaryShatter = materialForDamageType(part.material,damageTypes,secondaryType);
    result.parts[name] = {...part,baseHp:number(hp.value),hpSource:hp.source,secondaryShatter,
      damageEffects:effectRecords(unit,name),ammoStorage:ammoStorage(unit,name),
      damageParameterMissing:[...(!chain ? ['part-definition-unknown-or-ambiguous'] : []),...(number(hp.value) === null ? ['hp'] : []),...(!secondaryShatter ? ['secondary-shatter-material'] : [])]};
  }
  return result;
}
