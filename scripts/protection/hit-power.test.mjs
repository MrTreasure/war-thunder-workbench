import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { energyHitPower,distanceHitPower,restrainHitPower } from "../../previews/protection-result/hit-power.mjs";
const fixture=JSON.parse(readFileSync(new URL('./fixtures/native-hit-power.json',import.meta.url)));
test('56 base hit-power cases match isolated original instructions exactly',()=>{
 for(const row of fixture.hitPower){
  const input={...row,table:fixture.tables[row.tableId]};
  assert.equal((row.mode==='energy'?energyHitPower:distanceHitPower)(input),row.expected,JSON.stringify(row));
 }
});
test('45 nonpenetrating damage scales match original instruction block exactly',()=>{
 for(const row of fixture.restrain)assert.equal(restrainHitPower(row),row.expected,JSON.stringify(row));
});
test('hit-power helpers reject missing source tables and invalid numeric conditions',()=>{
 assert.throws(()=>energyHitPower({mass:1,speed:100,table:null}));
 assert.throws(()=>energyHitPower({mass:-1,speed:100,table:[]}));
 assert.throws(()=>restrainHitPower({power:1,available:NaN,effective:1,threshold:0,restrain:1}));
});

test('source material and part overrides preserve original fragment prohibitions',async()=>{
 const {resolveMaterial}=await import('../../previews/protection-result/materials.mjs');
 const material=resolveMaterial([
  {path:'root',properties:{armorClass:'steel'}},
  {path:'group',properties:{createSecondaryShatters:false}},
  {path:'part',properties:{genericDamageMult:3}},
 ],{steel:{genericDamageMult:2}});
 assert.equal(material.properties.createSecondaryShatters,false);
 assert.equal(material.sources.createSecondaryShatters,'group/createSecondaryShatters');
 assert.equal(material.properties.genericDamageMult,3);
 const crew=resolveMaterial([{path:'crew',properties:{armorClass:'crew'}}],{crew:{createSecondaryShatters:false}});
 assert.equal(crew.properties.createSecondaryShatters,false);
});
test('forbidden, internal, stopped and incomplete layers cannot be fragment sources',async()=>{
 const {fragmentSources,previewFragments}=await import('../../previews/protection-result/fragment-preview.mjs');
 const part=(flag,internal=false)=>({internal,damageResponse:{createSecondaryShatters:flag}});
 const layer=(node,penetrated=true,exit=true)=>({node,penetrated,exitContact:exit?{point:[0,0,0]}:null});
 const analysis={layers:[layer('forbidden'),layer('crew'),layer('stopped',false),layer('open',true,false),layer('allowed'),layer('unknown')]};
 const parts={forbidden:part(false),crew:part(true,true),stopped:part(true),open:part(true),allowed:part(true),unknown:{internal:false}};
 assert.deepEqual(fragmentSources(analysis,parts).map(c=>c.index),[4]);
 const shell={fragmentPreview:{preset:'fixture',sections:[{angles:[0,0],shatter:{count:1,distance:1}}]}};
 const args={analysis,parts,shell,nodes:[],direction:[0,0,1]};
 assert.equal((await previewFragments(args)).source.index,4);
 assert.equal((await previewFragments({...args,sourceIndex:0})).reason,'invalid-source');
 assert.equal((await previewFragments({...args,sourceIndex:4})).source.index,4);
});
