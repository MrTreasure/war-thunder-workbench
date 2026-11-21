import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProtectionEngine } from '../../previews/protection-result/engine/index.mjs';
const read = async path => JSON.parse(await readFile(new URL(`../../${path}`,import.meta.url)));
const library = await read('data/protection-ammunition.json');
const catalog = await read('data/protection-attackers.json');
test('every selectable computed round resolves to its own native kinetic parameters',()=>{
  const rounds = new Map(library.shells.map(s=>[s.id,s]));
  assert.equal(rounds.size,library.shells.length);
  for(const vehicle of catalog.vehicles) for(const item of vehicle.shells){
    assert.ok(!item.beltFilling); assert.notEqual(item.name,'Default');
    if(!item.engineId) continue;
    const shell = rounds.get(item.engineId); assert.ok(shell,item.engineId);
    assert.ok(item.engineId.startsWith(`${shell.nativeParameters.bulletName}@`));
    assert.ok(shell.penetrationTable.length && shell.compiledSlope);
    assert.ok(!/^(heat|he_|hesh)/.test(shell.type));
  }
});
test('shared ammunition works on an unrelated target without replacing projectile identity',async()=>{
  const data=await read('data/generated/protection-targets/germ_leopard_2a4.json');
  // Parameter records omit collision until the native decoder has supplied it.
  const engine=createProtectionEngine({...data,collision:{nodes:[]}});
  const p=library.shells.find(s=>s.id.includes('pzgr')) ?? library.shells[0];
  assert.ok(p);
  assert.equal(engine.ballistics({ammoId:p.id,distanceM:0}).penetrationMm,Math.fround(p.penetrationTable[0][1]));
});
