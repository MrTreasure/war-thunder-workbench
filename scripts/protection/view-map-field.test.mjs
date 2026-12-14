import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { protectionViewFrame } from '../../previews/protection-result/protection-view-frame.mjs';
import { protectionMapMargin } from '../../previews/protection-result/protection-map-margin.mjs';
import { viewMapRay } from '../../previews/protection-result/frontal-map.mjs';
import { sampleProtectionMap } from '../../previews/protection-result/engine/frontal-sampler.mjs';
import { createFrontalMapDisplay } from '../../previews/protection-result/frontal-map-render.mjs';

function camera() {
  const result=new THREE.PerspectiveCamera(36,3.2,.05,420);
  result.position.set(15,4,10);result.lookAt(0,1,0);result.updateMatrixWorld();return result;
}
const points=[-3,3].flatMap(x=>[0,3].flatMap(y=>[-2,2].map(z=>[x,y,z])));

test('vehicle crop spends samples on the model and roundtrips through the same frozen projection',()=>{
  const cam=camera(),frame=protectionViewFrame(cam,points,1920,600);
  assert(frame.width*frame.height<=40000);assert(frame.width<=512&&frame.height<=512);
  assert(frame.viewRect[2]<.4,'wide empty background must not receive most columns');
  const vp=new THREE.Matrix4().fromArray(frame.viewProjection);
  const projected=points.map(p=>new THREE.Vector3(...p).applyMatrix4(vp));
  const span=(Math.max(...projected.map(p=>p.x))-Math.min(...projected.map(p=>p.x)))/2;
  assert(frame.width*span/frame.viewRect[2]>192*span*3,'effective horizontal model samples improve by at least 3x for this wide viewport');
  for(const [x,y]of [[0,0],[frame.width-1,frame.height-1],[Math.floor(frame.width/2),Math.floor(frame.height/2)]]) {
    const ray=viewMapRay(frame,x,y),p=ray.origin.map((v,i)=>v+ray.direction[i]*10);
    const clip=new THREE.Vector3(p[0],p[1],-p[2]).applyMatrix4(vp);
    const u=((clip.x+1)/2-frame.viewRect[0])/frame.viewRect[2],v=((1-clip.y)/2-frame.viewRect[1])/frame.viewRect[3];
    assert(Math.abs(u*frame.width-(x+.5))<1e-8);assert(Math.abs(v*frame.height-(y+.5))<1e-8);
  }
  const snapshot=JSON.stringify(frame);cam.position.set(-20,3,0);cam.lookAt(0,1,0);cam.updateMatrixWorld();
  assert.equal(JSON.stringify(frame),snapshot);
});

test('signed penetration reserve locates a continuous physical threshold rather than a binary halfway vote',()=>{
  const parts={front:{internal:false},engine:{internal:true}};
  const layer=(node,available,required,distance)=>({members:[{node}],available,required,contact:{distance},penetrated:available>=required});
  const green={layers:[layer('front',384,350,1),layer('engine',34,200,2)]};
  const red={layers:[layer('front',384,400,1)]};
  const g=protectionMapMargin(green,parts,'armor',null,'penetrated'),r=protectionMapMargin(red,parts,'armor',null,'stopped');
  assert.equal(g,34);assert.equal(r,-16);
  assert.equal(g/(g-r),.68,'the verified reserve reaches zero at 68%, not halfway between verdict codes');
  assert(Number.isNaN(protectionMapMargin(green,parts,'armor',null,'unknown')));
  assert(Number.isNaN(protectionMapMargin(red,parts,'armor',null,'penetrated')),'contradictory field values cannot change a known verdict');
});

test('cropped progressive fields retain exact reserves and unknowns through transfer and float texture upload',async()=>{
  const frame={...protectionViewFrame(camera(),points,1920,600),width:5,height:3};
  let calls=0;const snapshots=[];
  for await(const chunk of sampleProtectionMap({frame,pause:async()=>{},sample(origin,direction){
    const call=calls++;return {point:origin.map((v,i)=>v+direction[i]*10),normal:[1,0,0],surfaceId:1,
      verdict:call%3===0?'unknown':call%3===1?'penetrated':'stopped',margin:call%3===0?NaN:call%3===1?34:-16};
  }})) snapshots.push(chunk);
  const final=snapshots.at(-1);assert.equal(calls,15);
  for(let i=0;i<15;i++) {
    const code=final.texels[i*4],margin=final.margins[i];
    if(code===3)assert(Number.isNaN(margin));else assert.equal(margin,code===1?34:-16);
  }
  snapshots[0].margins.fill(999);assert(!final.margins.includes(999));
  const display=createFrontalMapDisplay('ussr_t_80ud'),material=new THREE.MeshStandardMaterial();display.patchMaterial(material);
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <colorspace_fragment>'};material.onBeforeCompile(shader);
  display.update(final.texels,frame,final.surfaceTexels,final.margins);
  assert.deepEqual(shader.uniforms.protectionViewRect.value.toArray(),frame.viewRect);
  assert.equal(shader.uniforms.protectionMarginTexture.value.type,THREE.FloatType);
  assert.equal(shader.uniforms.protectionMarginTexture.value.format,THREE.RedFormat);
  assert.equal(shader.uniforms.protectionMarginTexture.value.image.data,final.margins);
  assert.equal(shader.uniforms.protectionMarginAvailable.value,true);
  display.dispose();material.dispose();
});
