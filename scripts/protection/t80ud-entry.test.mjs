import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createNativeDecoder } from '../../previews/protection-result/native-decoder.mjs';
import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from '../../previews/protection-result/engine/index.mjs';
import { penetrationReadout } from '../../previews/protection-result/penetration-readout.mjs';

test('default T80UD DM13 entry no longer depends on rear armor or an incidental internal hit',async()=>{
  const registry=JSON.parse(readFileSync(new URL('../../data/protection-native-registry.json',import.meta.url)));
  const target=registry.targets.ussr_t_80ud, key=target.collisionPack??target.pack;
  const root=process.env.WT_NATIVE_RESOURCES??'/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources';
  const bytes=readFileSync(`${root}/${key}`), parameters=readFileSync(new URL(`../../data/generated/protection-targets/${target.id}.json`,import.meta.url));
  const sha=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(sha(bytes),registry.resources[key].sha256);assert.equal(sha(parameters),target.dataSha256);
  const data=JSON.parse(parameters),decode=await createNativeDecoder(readFileSync(new URL('../../artifacts/private-native-browser/decoder.wasm',import.meta.url)));
  data.collision=decode(4,bytes,{model:target.model}).metadata;
  for(const node of data.collision.nodes)node.enabled=!data.rendering.hiddenNodes.includes(node.name.replace(/_dm$/,''));
  const engine=createProtectionEngine(data), ray=(y,z)=>({schemaVersion:ENGINE_SCHEMA,coordinateSystem:ENGINE_COORDINATES,
    vehicleId:target.id,ammoId:'120mm_dm13@c5a9d3e5303ab57f',distanceM:500,targetState:'fresh',ray:{origin:[7.151970486,y,z],direction:[-1,0,0]}});
  const gap=engine.evaluate(ray(1.25,0.18));
  assert.equal(gap.verdicts.armor,'penetrated');assert.equal(gap.verdicts.path,'stopped');
  assert(gap.analysis.layers.at(-1).members.some(m=>m.node==='superstructure_back_dm'));
  assert(gap.analysis.layers.at(-1).contact.distance-gap.analysis.layers[0].contact.distance>5);
  assert(gap.entryBoundary.distance>5.3&&gap.entryBoundary.distance<5.6);
  const readout=penetrationReadout(gap,data.parts);
  const expected=gap.analysis.layers.filter(l=>l.contact.distance<gap.entryBoundary.distance).reduce((sum,l)=>sum+l.required,0);
  assert.equal(readout.armorMm,expected);assert.equal(readout.title,'可击穿');
  // Two points that formerly alternated solely when the native-style seam
  // distance chain crossed 60 mm now retain both serial entry layers.
  const results=[-.276,-.275].map(z=>engine.evaluate(ray(.53,z)));
  assert.equal(results[0].verdicts.armor,results[1].verdicts.armor);
  for(const result of results) {
    assert(!result.analysis.layers.some(l=>l.members.some(m=>m.node==='superstructure_front_dm')&&l.members.some(m=>m.node==='body_bottom_dm')));
  }
  const frame={width:2,height:1,startX:7.151970486,minX:-4,maxX:7,maxY:.5305,minZ:-.2765,step:.001};
  let final;for await(const chunk of engine.sampleFrontalMap({ammoId:ray(0,0).ammoId,distanceM:500,frame,criterion:'armor'},{pause:async()=>{}}))final=chunk;
  const code={penetrated:1,stopped:2,unknown:3};
  assert.deepEqual([final.texels[0],final.texels[4]],results.map(result=>code[result.verdicts.armor]));
});
