import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

function fixture(unknown = false) {
  const data = JSON.parse(readFileSync(new URL('../../data/protection-analysis.json', import.meta.url)));
  const template = data.parts.body_shield_dm;
  const nodes = [2,1].map((x,i)=>({name:`plate${i}`,kind:'Mesh',behavior:1,
    transform:[[1,0,0],[0,1,0],[0,0,1],[0,0,0]],positions:[[x,0,0],[x,0.04,0],[x,0,0.04],[x,0.04,0.04]],indices:[0,1,2,2,1,3]}));
  const parts = Object.fromEntries(nodes.map(n=>[n.name,{...template, ...(unknown ? {contactMode:null} : {}), kinetic:{...template.kinetic,thickness:10}}]));
  return {...data,collision:{nodes},parts};
}
function viewFrame(x) {
  const camera = new THREE.PerspectiveCamera(35,1,0.05,10);
  camera.position.set(x,0.02,-0.02);camera.lookAt(1.5,0.02,-0.02);camera.updateMatrixWorld();
  const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  return {projection:'view',width:17,height:17,viewProjection:projection.toArray(),inverseViewProjection:projection.clone().invert().toArray(),
    cameraPosition:camera.position.toArray(),forward:camera.getWorldDirection(new THREE.Vector3()).toArray(),depthRange:10};
}
function adapter(t) {
  const worker=new Worker(new URL('./test-support/worker-harness.mjs',import.meta.url)), messages=[], waiters=[];
  t.after(()=>worker.terminate());
  worker.on('message',message=>{messages.push(message);for(const pending of [...waiters])if(pending.predicate(message)){
    waiters.splice(waiters.indexOf(pending),1);clearTimeout(pending.timer);pending.resolve(message);
  }});
  const wait=predicate=>new Promise((resolve,reject)=>{
    const pending={predicate,resolve,timer:setTimeout(()=>reject(Error('Worker response timeout')),10000)};waiters.push(pending);
  });
  const send=(message,predicate)=>{const pending=wait(predicate);worker.postMessage(message);return pending;};
  return {worker,messages,send};
}
// These authored plate-only fixtures have no compartment geometry. Use the
// explicit path criterion to test projection/cancellation rather than entry.
const mapRequest=(revision,frame)=>({type:'map',revision,shell:'120mm_dm23',distance:500,criterion:'path',...(frame?{frame}:{})});

test('Worker completes coarse-to-fine fixed and current-view maps; rear surfaces are not dyed', async t=>{
  const {send,messages}=adapter(t);
  const ready=await send({type:'init',data:fixture()},m=>m.type==='ready');
  assert(Array.isArray(ready.ammunition));assert.deepEqual(ready.ammunition,ready.engine.ammunition);
  const fixed=await send(mapRequest(1),m=>m.type==='map'&&m.revision===1&&m.done);
  assert.equal(fixed.progress,1);assert.equal(fixed.stride,1);
  const first=messages.find(m=>m.type==='map'&&m.revision===1);assert.equal(first.done,false);assert.equal(first.stride,8);
  assert(fixed.texels.some((v,i)=>i%4===0&&v===1));
  const current=await send(mapRequest(2,viewFrame(3)),m=>m.type==='map'&&m.revision===2&&m.done);
  assert.equal(current.frame.projection,'view');assert.equal(current.progress,1);
  assert(current.texels.some((v,i)=>i%4===0&&v===1),'front current-view ray reaches the plate');
  const rear=await send(mapRequest(3,viewFrame(0)),m=>m.type==='map'&&m.revision===3&&m.done);
  assert(rear.texels.every((v,i)=>i%4!==0||v===0),'back-facing single-sided plates have no front paint surface');
  assert(!messages.some(m=>m.type==='error'));
});

test('Worker cancellation acknowledges the boundary and emits no old frames while a replacement map completes', async t=>{
  const {send,messages}=adapter(t);
  await send({type:'init',data:fixture()},m=>m.type==='ready');
  const dense={width:128,height:128,minX:1,maxX:2,startX:3,maxY:0.04,minZ:0,step:0.04/128};
  await send(mapRequest(10,dense),m=>m.type==='map'&&m.revision===10);
  const acknowledgement=await send({type:'cancel',scope:'map',revision:10},m=>m.type==='cancelled'&&m.revision===10);
  const boundary=messages.indexOf(acknowledgement);
  await send(mapRequest(11,viewFrame(3)),m=>m.type==='map'&&m.revision===11&&m.done);
  assert(!messages.slice(boundary+1).some(m=>m.type==='map'&&m.revision===10));
  assert(!messages.some(m=>m.type==='map'&&m.revision===10&&m.done));
  assert(!messages.some(m=>m.type==='error'));
});

test('Worker keeps unknown protection unknown in every pass for fixed and current views', async t=>{
  const {send,messages}=adapter(t);
  await send({type:'init',data:fixture(true)},m=>m.type==='ready');
  for(const [revision,frame] of [[20,undefined],[21,viewFrame(3)]]) {
    const final=await send(mapRequest(revision,frame),m=>m.type==='map'&&m.revision===revision&&m.done);
    assert(final.texels.some((v,i)=>i%4===0&&v===3),'unknown surface must remain recorded');
    for(const chunk of messages.filter(m=>m.type==='map'&&m.revision===revision))
      assert(chunk.texels.every((v,i)=>i%4!==0||v===0||v===3),'no progressive pass invents green or red');
  }
  assert(!messages.some(m=>m.type==='error'));
});

test('Worker exposes path-only ammunition and runs explicit geometry without pretending to damage HP', async t=>{
  const {send,messages}=adapter(t), data=fixture();
  const shell={...data.shells.find(s=>s.id==='120mm_dm23'),id:'worker-path-only',damageModel:null};
  data.shells.push(shell);
  const ready=await send({type:'init',data},m=>m.type==='ready');
  const support=ready.ammunition.find(s=>s.ammoId===shell.id);
  assert.equal(support.path.supported,true);assert.equal(support.damage.supported,false);
  const input={type:'hit',id:30,revision:30,shot:true,reconstruction:false,damageEpoch:0,shell:shell.id,distance:500,origin:[3,0.02,0.02],direction:[-1,0,0]};
  const path=await send(input,m=>m.type==='hit'&&m.id===30);
  assert.equal(path.simulationMode,'path');assert.equal(path.damage,undefined);assert(path.first);
  const error=await send({...input,id:31,reconstruction:true},m=>m.type==='error'&&m.id===31);
  assert.equal(error.code,'UNSUPPORTED_DAMAGE');assert.match(error.message,/累计损伤不可用/);
  const reset=await send({type:'reset-damage'},m=>m.type==='damage-state');
  assert.equal(reset.damage.shots,0);assert.equal(reset.damage.epoch,1);assert.equal(reset.damageEpoch,1);
  assert.equal(messages.filter(m=>m.type==='error').length,1);
});

test('Worker transports kinetic-body-only partial damage with epoch, support and missing fragments intact', async t=>{
  const {send}=adapter(t),data=JSON.parse(readFileSync(new URL('../../data/protection-analysis.json',import.meta.url)));
  const original=data.shells.find(s=>s.id==='120mm_dm23');
  data.shells.push({...original,id:'worker-body-only',type:'aphe',nativeParameters:{...original.nativeParameters,explosiveMass:1},damageModel:{...original.damageModel,fragments:null}});
  const ready=await send({type:'init',data},m=>m.type==='ready');
  const support=ready.ammunition.find(s=>s.ammoId==='worker-body-only');
  assert.equal(support.damage.supported,true);assert.equal(support.damage.mode,'kinetic-body-only');
  assert.equal(support.fragments.supported,false);
  const result=await send({type:'hit',id:40,revision:40,shot:true,reconstruction:true,damageEpoch:0,shell:'worker-body-only',distance:500,origin:[0,1.4,10],direction:[0,0,-1]},m=>(m.type==='hit'||m.type==='error')&&m.id===40);
  assert.equal(result.type,'hit',result.message);
  assert.equal(result.simulationMode,'damage');assert.equal(result.damage.partial,true);
  assert.equal(result.damage.support.damage.mode,'kinetic-body-only');assert.equal(result.fragments.incomplete,true);
  assert(result.fragments.missing.includes('secondary-shatter-preset'));
  assert.equal(result.damageEpoch,0);assert.equal(result.damage.epoch,0);assert.equal(result.damage.shots,1);
});

test('Worker resets during an outstanding shot and accepts repeated new shots after acknowledgement', async t=>{
  const {send,worker,messages}=adapter(t), data=JSON.parse(readFileSync(new URL('../../data/protection-analysis.json',import.meta.url)));
  await send({type:'init',data},m=>m.type==='ready');
  const shot={type:'hit',revision:60,shot:true,reconstruction:true,damageEpoch:0,shell:'120mm_dm23',distance:500,origin:[3,0.02,0.02],direction:[-1,0,0]};
  worker.postMessage({...shot,id:60});
  const reset=await send({type:'reset-damage',resetId:61},m=>m.type==='damage-state'&&m.resetId===61);
  assert.equal(reset.damageEpoch,1); assert.equal(reset.damage.shots,0);
  const boundary=messages.indexOf(reset);
  for (const id of [62,63]) {
    const result=await send({...shot,id,damageEpoch:reset.damageEpoch},m=>(m.type==='hit'||m.type==='error')&&m.id===id);
    assert.equal(result.type,'hit',result.message); assert.equal(result.damageEpoch,1);
    assert.equal(result.damage.shots,id-61);
  }
  assert(!messages.slice(boundary+1).some(m=>m.type==='hit'&&m.id===60));
  const stale=await send({...shot,id:64},m=>m.type==='error'&&m.id===64);
  assert.equal(stale.code,'STALE_DAMAGE_EPOCH','a rejected shot must settle the UI instead of disappearing');
});

test('map hover uses a fixed frontal ray from either observation side while firing retains aim direction',async t=>{
  const {send}=adapter(t);await send({type:'init',data:fixture()},m=>m.type==='ready');
  const input={type:'hit',revision:70,shot:false,fixedFrontal:true,shell:'120mm_dm23',distance:500};
  const front=await send({...input,id:71,origin:[3,.02,.02],direction:[-1,0,0]},m=>m.type==='hit'&&m.id===71);
  const rear=await send({...input,id:72,origin:[-1,.02,.02],direction:[1,0,0]},m=>m.type==='hit'&&m.id===72);
  assert.equal(front.fixedFrontal,true);assert.equal(rear.fixedFrontal,true);
  assert.deepEqual(front.request.ray,rear.request.ray);assert.deepEqual(rear.request.ray.direction,[-1,0,0]);
  assert.deepEqual(front.analysis,rear.analysis);assert.deepEqual(front.verdicts,rear.verdicts);
  const fired=await send({...input,id:73,shot:true,reconstruction:false,damageEpoch:0,origin:[-1,.02,.02],direction:[1,0,0]},m=>m.type==='hit'&&m.id===73);
  assert.equal(fired.fixedFrontal,false);assert.deepEqual(fired.request.ray.direction,[1,0,0]);
});
