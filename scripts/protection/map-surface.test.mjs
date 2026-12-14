import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { writeProtectionSurface, readProtectionSurface, protectionCellsSharePlane } from '../../previews/protection-result/protection-map-surface.mjs';
import { sampleProtectionMap } from '../../previews/protection-result/engine/frontal-sampler.mjs';
import { createFrontalMapDisplay } from '../../previews/protection-result/frontal-map-render.mjs';

test('first-surface identity and outward normal survive octahedral packing on all hemispheres',()=>{
  for (const normal of [[1,0,0],[-1,0,0],[0,1,0],[0,0,-1],[1,-2,3],[-1,2,-3]]) {
    const bytes=new Uint8Array(4);writeProtectionSurface(bytes,0,513,normal);
    const decoded=readProtectionSurface(bytes);
    assert.equal(decoded.id,513);
    const n=normal.map(v=>v/Math.hypot(...normal));
    assert(decoded.normal.reduce((sum,v,i)=>sum+v*n[i],0)>0.9998);
  }
});

test('progressive map preserves first-contact parts and opposing normals alongside exact verdicts',async()=>{
  const frame={width:8,height:4,minX:0,maxX:2,startX:3,minZ:0,maxY:4,step:1};
  let final;
  for await(const chunk of sampleProtectionMap({frame,pause:async()=>{},sample(origin){
    return {point:[2,origin[1],origin[2]],verdict:origin[2]<4?'penetrated':'stopped',
      surfaceId:origin[2]<4?1:2,normal:origin[2]<4?[1,0,0]:[0,1,0]};
  }})) final=chunk;
  for(let y=0;y<4;y++)for(let x=0;x<8;x++) {
    const offset=(y*8+x)*4, s=readProtectionSurface(final.surfaceTexels,offset);
    assert.equal(s.id,x<4?1:2);assert.equal(final.texels[offset],x<4?1:2);
    assert(s.normal[x<4?0:1]>0.999);
  }
  const display=createFrontalMapDisplay('sw_leopard_2a6nl'), material=new THREE.MeshStandardMaterial();
  display.patchMaterial(material);
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <colorspace_fragment>'};material.onBeforeCompile(shader);
  display.update(final.texels,frame,final.surfaceTexels);
  assert.equal(shader.uniforms.protectionSurfaceTexture.value.image.data,final.surfaceTexels);
  assert.equal(shader.uniforms.protectionSurfaceAvailable.value,true);
  assert.equal(shader.uniforms.protectionShowBlocked.value,false,'blocked surfaces keep their native material by default');
  display.setBlockedVisible(true);
  assert.equal(shader.uniforms.protectionShowBlocked.value,true);
  assert.equal(shader.uniforms.frontalMapTexture.value.image.data,final.texels,'the red diagnostic toggle never rewrites verdicts');
  display.dispose();material.dispose();
});

test('coverage support can cross a sloping source plane but never a separate parallel layer or component',()=>{
  const surface=new Uint8Array(4),otherPart=new Uint8Array(4),otherNormal=new Uint8Array(4);
  writeProtectionSurface(surface,0,27,[1,1,0]);writeProtectionSurface(otherPart,0,28,[1,1,0]);writeProtectionSurface(otherNormal,0,27,[1,0,0]);
  const input={surface,centerSurface:surface,centerDepth:2,depth:2.02,offset:[0,1],steps:[.02,.02],depthRange:10};
  assert.equal(protectionCellsSharePlane(input),true,'slope changes first depth without changing the physical plane');
  assert.equal(protectionCellsSharePlane({...input,depth:2.10}),false,'a parallel layer 8 cm away cannot fill a tint hole');
  assert.equal(protectionCellsSharePlane({...input,surface:otherPart}),false);
  assert.equal(protectionCellsSharePlane({...input,surface:otherNormal}),false);
});
