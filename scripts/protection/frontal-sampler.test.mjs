import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { sampleProtectionMap } from '../../previews/protection-result/engine/frontal-sampler.mjs';
import { viewMapRay, writeViewMapTexel } from '../../previews/protection-result/frontal-map.mjs';
import { ammunitionSupport, acceptsDamageSnapshot, damageCoverage, fragmentProgressText, fragmentSummaryText } from '../../previews/protection-result/protection-capabilities.mjs';
import { createFrontalMapDisplay } from '../../previews/protection-result/frontal-map-render.mjs';

function viewFrame(position = [10, 3, 4]) {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.fromArray(position); camera.lookAt(0, 1, 0); camera.updateMatrixWorld();
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return { projection: 'view', width: 9, height: 9, inverseViewProjection: projection.clone().invert().toArray(),
    viewProjection: projection.toArray(), cameraPosition: position, forward: camera.getWorldDirection(new THREE.Vector3()).toArray(), depthRange: 100 };
}
test('view samples roundtrip onto the same pixel from multiple camera directions and mirror Z only once', () => {
  for (const position of [[10,3,4], [-10,2,4], [0,8,-12]]) {
    const frame = viewFrame(position), projection = new THREE.Matrix4().fromArray(frame.viewProjection);
    for (const [x, y] of [[0,0],[4,4],[8,8],[2,7]]) {
      const {origin, direction} = viewMapRay(frame, x, y);
      assert(Math.abs(Math.hypot(...direction) - 1) < 1e-12);
      const point = origin.map((v,i) => v + direction[i] * 10);
      const ndc = new THREE.Vector3(point[0], point[1], -point[2]).applyMatrix4(projection);
      assert(Math.abs((ndc.x + 1) / 2 * frame.width - (x + 0.5)) < 1e-9);
      assert(Math.abs((1 - ndc.y) / 2 * frame.height - (y + 0.5)) < 1e-9);
      const cell = new Uint8Array(4); writeViewMapTexel(cell, 0, 1, point, frame);
      const expected = [point[0],point[1],-point[2]].reduce((s,v,i) => s + (v-frame.cameraPosition[i])*frame.forward[i],0);
      assert(Math.abs(((cell[1]<<8)|cell[2]) / 65535 * frame.depthRange - expected) < frame.depthRange / 65535);
    }
  }
});
test('progressive map refines every sample, preserves unknowns, and yields independent transferable snapshots', async () => {
  const frame = { width: 9, height: 9, minX: 0, maxX: 2, startX: 3, maxY: 9, minZ: 0, step: 1 };
  const chunks = [], calls = [];
  for await (const chunk of sampleProtectionMap({frame, pause: async () => {}, sample(origin, direction) {
    calls.push([origin, direction]);
    return { verdict: origin[2] < 4 ? 'penetrated' : origin[2] < 7 ? 'stopped' : 'unknown', point: [2, origin[1], origin[2]] };
  }})) chunks.push(chunk);
  assert.deepEqual([...new Set(chunks.map(c=>c.stride))], [8,4,2,1]);
  assert.equal(chunks.at(-1).done, true); assert.equal(chunks.at(-1).progress, 1);
  assert(chunks.slice(0,-1).every(c=>!c.done));
  assert.equal(calls.length, frame.width * frame.height);
  assert.equal(new Set(calls.map(([origin]) => origin.join(","))).size, frame.width * frame.height); assert(calls.every(([,d])=>d[0] === -1 && d[1] === 0 && d[2] === 0));
  const final = chunks.at(-1).texels;
  for (let y=0;y<9;y++) for(let x=0;x<9;x++) assert.equal(final[(y*9+x)*4], x<4 ? 1 : x<7 ? 2 : 3);
  const before = chunks[1].texels[0]; chunks[0].texels.fill(99); assert.equal(chunks[1].texels[0], before);
});
test('cancellation at a progressive yield prevents any subsequent sampling or final result', async () => {
  let cancelled = false, calls = 0;
  const iterator = sampleProtectionMap({frame: viewFrame(), cancelled:()=>cancelled, pause:async()=>{}, sample(){calls++;return null;}});
  const first = await iterator.next(); assert.equal(first.value.done, false);
  const count = calls; cancelled = true;
  assert.equal((await iterator.next()).done, true); assert.equal(calls,count);
});
test('view rendering keeps raw verdict texels and requires nearest-surface depth and facing', () => {
  const display = createFrontalMapDisplay('cn_ztz_88a'), material = new THREE.MeshStandardMaterial();
  display.patchMaterial(material);
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <colorspace_fragment>'};
  material.onBeforeCompile(shader);
  const frame=viewFrame(), texels=new Uint8Array(frame.width*frame.height*4);
  display.update(texels,frame);
  assert.equal(shader.uniforms.frontalMapTexture.value.image.data, texels);
  assert.equal(shader.uniforms.protectionView.value,true);
  assert.match(shader.fragmentShader,/if \(support <= 0.0001\) return lit/);
  assert.match(shader.fragmentShader,/if \(facing <= 0.0001/);
  display.dispose();material.dispose();
});
test('path-only capability works as list or dictionary; HP snapshots reject old epochs and reversed shots', () => {
  const record={ammoId:'path-only', path:{supported:true},damage:{supported:false,missing:['damage calibration']}};
  assert.equal(ammunitionSupport({ammunition:[record]},'path-only'),record);
  assert.equal(ammunitionSupport({ammunition:{'path-only':record}},'path-only'),record);
  assert.equal(ammunitionSupport(null,'path-only').path.supported,false);
  assert.equal(acceptsDamageSnapshot({epoch:0,shots:10},1,0),false);
  assert.equal(acceptsDamageSnapshot({epoch:1,shots:1},1,2),false);
  assert.equal(acceptsDamageSnapshot({epoch:1,shots:2},1,2),true);
  assert.equal(acceptsDamageSnapshot({shots:3},1,2),false);
});

test('real complete vehicle solver and sampler agree from a rear viewing direction; the centre ray supplies no verdict', async () => {
  const { readFileSync } = await import('node:fs');
  const { compileCollision } = await import('../../previews/protection-result/geometry.mjs');
  const { analyzeKineticPath } = await import('../../previews/protection-result/shot.mjs');
  const { classifyProtection } = await import('../../previews/protection-result/engine/contract.mjs');
  const { createFrontalSampler } = await import('../../previews/protection-result/engine/frontal-sampler.mjs');
  const fixture = JSON.parse(readFileSync(new URL('../../data/protection-analysis.json', import.meta.url)));
  const nodes = compileCollision(fixture.collision.nodes);
  const bounds = [0,1,2].map(axis => [Math.min(...nodes.map(n=>n.bounds[axis][0])),Math.max(...nodes.map(n=>n.bounds[axis][1]))]);
  const frame = viewFrame([-10,2,4]); frame.width=frame.height=3;
  let calculateCalls=0;
  const calculate = (request,direction,origin,centerContacts) => {
    calculateCalls++;
    return analyzeKineticPath({ nodes, parts:fixture.parts, shell:fixture.shells.find(s=>s.id===request.ammoId), rules:fixture.rules,
      distance:request.distanceM, origin, direction, centerContacts });
  };
  const sampler = createFrontalSampler({bounds,nodes,parts:fixture.parts,vehicleId:fixture.vehicleId,resolve:x=>x,calculate});
  let final;
  for await (const chunk of sampler({ammoId:'120mm_dm23',distanceM:500,frame,criterion:'path'},{pause:async()=>{}})) final=chunk;
  assert(final.done); assert(calculateCalls>0);
  for(let y=0;y<3;y++) for(let x=0;x<3;x++) {
    const ray=viewMapRay(frame,x,y), code=final.texels[(y*3+x)*4];
    if (!code) continue;
    const full = calculate({ammoId:'120mm_dm23',distanceM:500},ray.direction,ray.origin);
    assert.equal(code,{penetrated:1,stopped:2,unknown:3,miss:0}[classifyProtection(full,'path')]);
  }
});


test('partial damage and kinetic-body-only coverage never claim complete support or absent fragments', () => {
  const support = {damage:{supported:true,mode:'kinetic-body-only',limitations:['local-reconstruction-not-native-parity','explosive-payload-not-simulated']},
    fragments:{supported:false,missing:['secondary-shatter-preset']},effects:{supported:false,missing:['target-damage-effects']}};
  const coverage=damageCoverage({support,damage:{partial:true,missing:['part-health:unknown']},fragments:{incomplete:true,truncated:true}});
  assert.equal(coverage.partial,true);assert.equal(coverage.bodyOnly,true);
  assert.match(coverage.label,/局部损伤.*仅弹体动能/);
  assert.match(coverage.detail,/未计算装药爆炸与引信后效/);
  assert.match(coverage.detail,/部件缺少耐久/);
  assert.match(coverage.detail,/缺少二次破片/);
  assert.match(coverage.detail,/达到计算上限/);
  assert.equal(damageCoverage({damage:{partial:true}}).partial,true);
  const available={damage:{supported:true,mode:'kinetic',limitations:['local-reconstruction-not-native-parity']},fragments:{supported:true},effects:{supported:true}};
  assert.equal(damageCoverage({support:available}).partial,false);
  assert.equal(damageCoverage({support:available,damage:{missing:['damage-effects:part']}}).partial,true);
});
test('fragment progress distinguishes a computation budget from a geometric preview total', () => {
  const damage=fragmentProgressText({stage:'secondary-shatter',completed:80,total:2048});
  assert.match(damage,/已检查 80 条/);assert.match(damage,/上限 2048 条/);
  assert.doesNotMatch(damage,/80 \/ 2048|100%|完成/);
  const preview=fragmentProgressText({stage:'fragment-geometry',completed:3,total:10});
  assert.match(preview,/几何破片预览 3 \/ 10.*不计算伤害/);
});


test('fragment summaries prefer missing parameters and partial budgets, and count every source', () => {
  for(const fragments of [{missing:['secondary-shatter-preset'],rays:[]}, {incomplete:true,rays:[]}, {reason:'missing-preset',rays:[]}]) {
    const text=fragmentSummaryText(fragments,{});
    assert.match(text,/缺少|部分结果/);assert.doesNotMatch(text,/未记录符合生成条件/);
  }
  const full={kind:'reconstructed-damage',sources:[{index:1},{index:3}],source:{index:1},rays:[{}, {}, {}]};
  assert.match(fragmentSummaryText(full,{}),/2 个破片来源、3 条路径.*已参与本地损伤重建/);
  const partial=fragmentSummaryText({...full,truncated:true},{});
  assert.match(partial,/达到计算上限.*2 个破片来源、3 条路径.*未计算部分未知/);
  assert.match(fragmentSummaryText({...full,kind:'preset-geometry-preview'},null),/几何预览，未计算破片伤害/);
});


test('view passes cache exact coordinates including misses and unknowns without retaining a previous frame', async () => {
  for (const [width,height] of [[9,9],[16,7],[1,1]]) {
    const frame={...viewFrame(),width,height};
    const projection = new THREE.Matrix4().fromArray(frame.viewProjection);
    const expected = new Uint8Array(width*height*4);
    function result(origin,direction) {
      const point=origin.map((v,i)=>v+direction[i]*10);
      const ndc=new THREE.Vector3(point[0],point[1],-point[2]).applyMatrix4(projection);
      const x=Math.round((ndc.x+1)*width/2-0.5), y=Math.round((1-ndc.y)*height/2-0.5);
      return (x+y)%4===0 ? null : {verdict:(x+y)%3===0?'unknown':(x+y)%2===0?'penetrated':'stopped',point};
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
      const ray=viewMapRay(frame,x,y),hit=result(ray.origin,ray.direction);
      if(hit)writeViewMapTexel(expected,(y*width+x)*4,{unknown:3,penetrated:1,stopped:2}[hit.verdict],hit.point,frame);
    }
    for(let run=0;run<2;run++) {
      let calls=0,final;
      for await(const chunk of sampleProtectionMap({frame,pause:async()=>{},sample(origin,direction){calls++;return result(origin,direction);}})) final=chunk;
      assert.equal(calls,width*height);assert.equal(final.done,true);
      assert.deepEqual(final.texels,expected);
    }
  }
});

test('view depth fitting derives a capped map-texel tolerance and retains the first surface plane', async () => {
  const {protectionDepthGradient,protectionDepthMatch,protectionDepthFit}=await import('../../previews/protection-result/protection-map-depth.mjs');
  // A 128-column map displayed at 1024 pixels: depth changes per sample texel
  // are eight times the screen derivative, independent of canvas resolution.
  const gradient=protectionDepthGradient([128/1024,0],[0,128/1024],0.012,0.006);
  assert.deepEqual(gradient,[0.096,0.048]);
  const offset=[0.49,0.49],surfaceDepth=10;
  const sampleDepth=surfaceDepth+gradient[0]*offset[0]+gradient[1]*offset[1];
  assert(sampleDepth-surfaceDepth>protectionDepthFit.baseMetres,'the old constant would reject this same sloping surface');
  const input={surfaceDepth,sampleDepth,offset,gradient,depthRange:420};
  const match=protectionDepthMatch(input);
  assert.equal(match.matches,true);assert(match.tolerance>0.035);assert(match.tolerance<=0.12);
  const fineGradient=protectionDepthGradient([256/1024,0],[0,256/1024],0.012,0.006);
  const finer=protectionDepthMatch({...input,gradient:fineGradient});
  assert(finer.tolerance<match.tolerance,'finer maps need less fitting tolerance');
  const farLayer=protectionDepthMatch({...input,surfaceDepth:surfaceDepth+0.06});
  assert(Math.abs(surfaceDepth+0.06-sampleDepth)<match.tolerance,'a raw-depth test alone would admit this other layer');
  assert.equal(farLayer.matches,false,'surface-plane fitting rejects the other layer despite the adaptive envelope');
  const grazing=protectionDepthMatch({...input,gradient:[10,10]});
  assert.equal(grazing.tolerance,0.12);assert.equal(grazing.matches,false);
  assert.deepEqual(protectionDepthGradient([0,0],[0,0],1,1),[0,0]);
});
test('view shader applies adaptive fitting before early exits and retains nearest-depth, facing and unknown gates', () => {
  const display=createFrontalMapDisplay(), material=new THREE.MeshStandardMaterial();display.patchMaterial(material);
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <colorspace_fragment>'};
  material.onBeforeCompile(shader);
  const source=shader.fragmentShader;
  assert.match(source,/min\(protectionDepthFit.y, base \+ fitUncertainty\)/);
  assert.match(source,/abs\(projectedDepth - sampleDepth\)/);
  assert.doesNotMatch(source,/abs\(surfaceDepth - sampleDepth\)/);
  assert.match(source,/gl_FrontFacing \? 1.0 : -1.0/);
  assert.match(source,/cross\(dFdx\(pos\), dFdy\(pos\)\)/);
  assert.doesNotMatch(source,/vProtectionNormal|vFrontalSurface.w/);
  assert(source.indexOf('dFdx(pixel)')<source.indexOf('if (facing <= 0.0001'));
  assert.match(source,/if \(support <= 0.0001\) return lit/);
  assert.match(source,/if \(center.r < 1.0 \|\| center.r > 2.0\) return lit/);
  assert.deepEqual(shader.uniforms.protectionDepthFit.value.toArray(),[0.035,0.12]);
  display.dispose();material.dispose();
});
