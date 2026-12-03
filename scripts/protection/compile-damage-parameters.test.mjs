import test from 'node:test';
import assert from 'node:assert/strict';
import { compileShellDamage, compileFragmentPreview, augmentTargetDamage } from './compile-damage-parameters.mjs';
import { readDamageParameterFixture } from './verify-damage-parameter-fixture.mjs';
const {fixture,data:fixtureData} = readDamageParameterFixture();
const {damageModel:d,bullet:b,unit,damageTypes:types} = fixtureData;
const model = compileShellDamage(b,d);
const material = {properties:{armorThickness:0,armorQuality:1,armorThrough:0,armorEffectiveThicknessMax:2147440000,minSolidArmorThickness:0,ignoreSolidDimension:false,allowRicochet:true,secondaryShatterArmorQuality:0,secondaryShatterEffectiveThicknessMax:0},sources:{}};
const parts = Object.fromEntries(['ammo_turret_01_dm','ammo_body_01_dm','driver_dm'].map(name=>[name,{material,propertyPaths:{}}]));

test('minimal excerpts carry archive, full source and individual field hashes',()=>{
  assert.equal(fixture.archive.sha256,'0ed24a1c1d0b0dd3dfb57aeb8aa4f2cf19430e9305cd6db6ccdb00e8e59d376a');
  assert.equal(fixture.archive.version,'2.61.0.33');
  assert.equal(fixture.sources.damage.decodedSha256,'1f310db84166d269f278ed11e72cddb275817ad666404cd627bd969441a7f690');
  assert.equal(fixture.excerpts.length,35);
  assert.deepEqual(Object.keys(unit),['DamageParts','DamageEffects','ammoStowages']);
  assert.deepEqual(Object.keys(unit.DamageParts).sort(),['ammo','crew','hp']);
  assert.deepEqual(Object.keys(d.secondaryShatters).sort(),['ap_large_caliber','apds_fs_long']);
});
test('real 3BM60 uses native long-rod preset, curves, energy and exact calibers',()=>{
  assert.equal(model.mechanism,'kinetic'); assert.deepEqual(model.missing,[]);
  assert.equal(model.fragments.preset,'apds_fs_long');
  assert.deepEqual(model.fragments.sections.map(s=>s.shatter.count),[10,45,50]);
  assert.deepEqual(model.fragments.remainingPenetration.count,[[50,Math.fround(0.6)],[400,1.5]]);
  assert.deepEqual(model.fragments.caliberThickness,[[0.5,Math.fround(0.9)],[1,1]]);
  assert.equal(model.fragments.minShatterAngle,15);
  assert.deepEqual(model.energyTable,Object.values(d.kineticEnergyToDamage));
  assert.deepEqual(model.subcaliberMassTable,Object.values(d.subcaliberDamageMass));
  assert.equal(model.damageCaliber,b.damageCaliber); assert.equal(model.caliber,0.125);
  assert.deepEqual(compileFragmentPreview(model).sections,model.fragments.sections);
});
test('missing preset, energy and curves remain unknown; no invented default preset',()=>{
  const dm=structuredClone(d);delete dm.kineticEnergyToDamage;
  const missing=compileShellDamage({...b,secondaryShattersPreset:'not-a-client-preset'},dm);
  assert.equal(missing.fragments,null); assert.equal(missing.energyTable,null);
  assert.ok(missing.missing.includes('fragment-preset'));
  const fragment=structuredClone(d);delete fragment.secondaryShatters.apds_fs_long.residualArmorPenetrationToShatterDamageMult;
  assert.equal(compileShellDamage(b,fragment).fragments.remainingPenetration.damage,null);
  const massSchema=compileShellDamage({...b,secondaryShattersPreset:'ap_large_caliber'},d);
  assert.ok(massSchema.missing.includes('fragment-sections-fixed-count'));
});
test('APHE and kinetic explosive fill never claim complete explosive aftereffects',()=>{
  for (const bullet of [{...b,bulletType:'aphe'},{...b,bulletType:'aphebc_tank'},{...b,explosiveMass:0.1}]) {
    const m=compileShellDamage(bullet,d);assert.equal(m.mechanism,'kinetic-body-only');assert.ok(m.missing.includes('explosive-aftereffect-not-simulated'));
  }
  assert.equal(compileShellDamage({...b,bulletType:'heat'},d).mechanism,'unsupported');
});
test('real target stowage inheritance preserves false and true; no bustle-name guessing',()=>{
  const data={parts:{...parts,ammo_turret_unknown_dm:{material}}};
  const out=augmentTargetDamage(data,unit,d,types);
  assert.equal(out.parts.ammo_turret_01_dm.ammoStorage.fatalExplosion,false);
  assert.equal(out.parts.ammo_body_01_dm.ammoStorage.fatalExplosion,true);
  assert.equal(out.parts.ammo_body_01_dm.ammoStorage.source,'ammoStowages/ammo1/fatalExplosion');
  assert.equal(out.parts.ammo_turret_unknown_dm.ammoStorage.fatalExplosion,null);
  assert.equal(out.parts.driver_dm.baseHp,unit.DamageParts.crew.hp);
  assert.equal(data.parts.driver_dm.baseHp,undefined); // pure function
});
test('native filters, zero thresholds and probabilities, and false survive normalization',()=>{
  const u=structuredClone(unit);
  // Mutate the real client schema to exercise explicit false/zero and exclusion.
  u.DamageEffects.part=[{name:'driver_dm',onHit:{damageType:['generic','genericLongRod'],notDamageType:'fire',damage:0,fire:0,expl:0,fHitCritical:false},onKill:{notDamageType:['secondaryShatter'],full_expl:0}}];
  u.DamageParts.crew.hp=0;
  const p=augmentTargetDamage({parts},u,d,types).parts.driver_dm;
  assert.equal(p.baseHp,0);assert.equal(p.secondaryShatter.typeQuality,0);assert.equal(p.secondaryShatter.effectiveMax,0);
  assert.deepEqual(p.damageEffects.hits[0].notDamageType,['fire']);assert.equal(p.damageEffects.hits[0].damage,0);
  assert.equal(p.damageEffects.hits[0].fire,0);assert.equal(p.damageEffects.hits[0].fHitCritical,false);
  assert.equal(p.damageEffects.kills[0].damage,null);assert.equal(p.damageEffects.kills[0].full_expl,0);
});
test('ambiguous part ancestry does not invent HP, invalid storage value stays unknown',()=>{
  const u=structuredClone(unit);u.DamageParts.other={hp:99,driver_dm:{}};
  const out=augmentTargetDamage({parts},u,d,types);assert.equal(out.parts.driver_dm.baseHp,null);
  const unknown=structuredClone(unit);delete unknown.ammoStowages.ammo1.fatalExplosion;
  assert.equal(augmentTargetDamage({parts},unknown,d,types).parts.ammo_body_01_dm.ammoStorage.fatalExplosion,null);
});
