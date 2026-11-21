import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileCollision, traceContacts } from "../../previews/protection-result/geometry.mjs";
import { fragmentDirections, previewFragments } from "../../previews/protection-result/fragment-preview.mjs";
import { primaryEvents, trajectory } from "../../previews/protection-result/engine/events.mjs";
import { playbackState } from "../../previews/protection-result/playback.mjs";
const data = JSON.parse(readFileSync(new URL("../../data/protection-analysis.json", import.meta.url)));

test("BVH preserves exact original triangle contacts across 500 real-model rays", () => {
  const accelerated = compileCollision(data.collision.nodes), brute = compileCollision(data.collision.nodes, { acceleration:false });
  for (let i=0;i<500;i++) {
    const a=i*2.399963229728653, origin=[12*Math.cos(a),0.1+(i%17)*0.22,12*Math.sin(a)];
    const target=[((i%13)-6)*0.3,0.5+(i%7)*0.2,((i%11)-5)*0.2];
    const direction=target.map((v,j)=>v-origin[j]);
    assert.deepEqual(traceContacts(accelerated,origin,direction),traceContacts(brute,origin,direction));
  }
});
test("original fragment section bounds and counts are preserved for every axis", () => {
  const sections=data.shells.find(s=>s.id==='120mm_dm23').fragmentPreview.sections;
  for(const direction of [[1,0,0],[0,1,0],[0,-1,0],[-2,1,3]]) {
    const rays=fragmentDirections(sections,direction),length=Math.hypot(...direction);
    assert.equal(rays.length,105);
    for(const ray of rays){
      assert(Math.abs(Math.hypot(...ray.direction)-1)<1e-12);
      const angle=Math.acos(ray.direction.reduce((n,v,j)=>n+v*direction[j]/length,0))*180/Math.PI;
      assert(angle>=sections[ray.section].angles[0]&&angle<=sections[ray.section].angles[1]);
    }
  }
  assert.throws(()=>fragmentDirections(sections,[0,0,0]));
});
test("fragment preview stops at unknown shielding and never invents a missing armor exit",async()=>{
  const plate=(name,z)=>({name,kind:'Mesh',behavior:1,transform:[[1,0,0],[0,1,0],[0,0,1],[0,0,0]],positions:[[-10,-10,z],[10,-10,z],[10,10,z],[-10,10,z]],indices:[0,1,2,0,2,3]});
  const shell={fragmentPreview:{preset:'test',sections:[{angles:[0,0],shatter:{count:1,distance:5}}]}};
  const parts={armor:{internal:false,damageResponse:{createSecondaryShatters:true}},crew:{internal:true}},nodes=compileCollision([plate('unknown',1),plate('crew',2)]);
  const layer={node:'armor',penetrated:true,exitContact:{point:[0,0,0]}};
  const args={analysis:{layers:[layer]},shell,parts,nodes,direction:[0,0,1]};
  const result=await previewFragments(args);
  assert.equal(result.rays[0].node,'unknown');assert.deepEqual(result.contacts,[]);
  assert.equal(result.nativeDamageVerified,false);
  assert.equal((await previewFragments({...args,analysis:{layers:[{...layer,exitContact:null}]}})).reason,'no-eligible-source');
  assert.equal(await previewFragments({...args,cancelled:()=>true}),null);
});
test("scrubbing highlights only reached contacts and stops at the blocking layer",()=>{
  const a={layers:[{contact:{distance:10,point:[0,0,10]},exitContact:{distance:11,point:[0,0,11]},penetrated:true,members:[{node:'armor'}]},
    {contact:{distance:12,point:[0,0,12]},exitContact:{distance:15,point:[0,0,15]},penetrated:false,members:[{node:'crew'}]}]};
  const parts={crew:{internal:true}};
  const result={analysis:a,events:primaryEvents(a,parts),trajectory:trajectory(a,a.layers[0].contact)};
  assert.deepEqual(playbackState(result,.1).internals,[]);
  assert.deepEqual(playbackState(result,.4).internals,[]);
  assert.deepEqual(playbackState(result,1).internals,['crew']);
  assert.equal(playbackState(result,1).distance,12);
  assert.deepEqual(playbackState(result,0).internals,[]);
});
