import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {createNativeDecoder} from '../../previews/protection-result/native-decoder.mjs';
import {createAnalysisSurface} from '../../previews/protection-result/analysis-surface.mjs';
import {createFrontalMapDisplay} from '../../previews/protection-result/frontal-map-render.mjs';
import {mirrorZ,transformPoint,compileCollision} from '../../previews/protection-result/geometry.mjs';
import {protectionDepthMatch} from '../../previews/protection-result/protection-map-depth.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function collectDisplayEvidence() {
  const registry=JSON.parse(readFileSync(new URL('../../data/protection-native-registry.json',import.meta.url)));
  const target=registry.targets.sw_leopard_2a6nl,key=target.collisionPack??target.pack;
  const root=process.env.WT_NATIVE_RESOURCES??'/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources';
  const bytes=readFileSync(join(root,key)),parameterBytes=readFileSync(new URL(`../../data/generated/protection-targets/${target.id}.json`,import.meta.url));
  assert.equal(sha(bytes),registry.resources[key].sha256);assert.equal(bytes.length,registry.resources[key].size);
  assert.equal(sha(parameterBytes),target.dataSha256);
  const decoderBytes=readFileSync(new URL('../../artifacts/private-native-browser/decoder.wasm',import.meta.url));
  const decode=await createNativeDecoder(decoderBytes),data=JSON.parse(parameterBytes),nodes=decode(4,bytes,{model:target.model}).metadata.nodes;
  const node=nodes.find(n=>n.name==='body_front_dm');assert(node);
  const display=createFrontalMapDisplay(target.id),surface=createAnalysisSurface([node],data.parts,display),geometry=surface.mesh.geometry;
  assert.equal(geometry.index,null);
  const old=new THREE.BufferGeometry();old.setAttribute('position',new THREE.Float32BufferAttribute(node.positions.flatMap(p=>mirrorZ(transformPoint(p,node.transform))),3));
  const determinant=new THREE.Matrix3().set(...[0,1,2].flatMap(row=>[0,1,2].map(column=>node.transform[column][row]))).determinant();
  const indices=[];for(let i=0;i<node.indices.length;i+=3){const [a,b,c]=node.indices.slice(i,i+3);indices.push(a,determinant>0?c:b,determinant>0?b:c);}
  old.setIndex(indices);old.computeVertexNormals();
  const triangle=12,ids=indices.slice(triangle*3,triangle*3+3),direction=new THREE.Vector3(.85,.35,.75).normalize();
  const before=ids.map(i=>new THREE.Vector3().fromBufferAttribute(old.attributes.normal,i));
  const after=[0,1,2].map(i=>new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal,triangle*3+i));
  const p=[0,1,2].map(i=>new THREE.Vector3().fromBufferAttribute(geometry.attributes.position,triangle*3+i));
  const face=new THREE.Vector3().crossVectors(p[1].clone().sub(p[0]),p[2].clone().sub(p[0])).normalize();
  const beforeFacing=before.reduce((a,b)=>a.add(b),new THREE.Vector3()).normalize().dot(direction),afterFacing=after[0].dot(direction);
  assert(beforeFacing<0.04);assert(afterFacing>0.04);assert(Math.abs(afterFacing-face.dot(direction))<1e-6);
  const compiled=compileCollision([node])[0];let maximumNormalError=0;
  for(let t=0;t<node.indices.length/3;t++) {
    const original=compiled.triangles.slice(t*12+9,t*12+12),expected=new THREE.Vector3(original[0],original[1],-original[2]);
    for(let corner=0;corner<3;corner++)maximumNormalError=Math.max(maximumNormalError,new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal,t*3+corner).distanceTo(expected));
  }
  assert(maximumNormalError<1e-5,'all face normals agree with native collision orientation after exactly one Z mirror');
  const slope={surfaceDepth:10,sampleDepth:10.2,offset:[0.5,0],gradient:[0.4,0],depthRange:420};
  const samePlane=protectionDepthMatch(slope),parallelLayer=protectionDepthMatch({...slope,sampleDepth:10.26});
  assert(samePlane.matches);assert(!parallelLayer.matches);
  const result={schema:1,kind:'cpu-display-regression',targetId:target.id,
    inputs:{collisionSha256:sha(bytes),collisionBytes:bytes.length,parametersSha256:sha(parameterBytes),decoderSha256:sha(decoderBytes)},
    normal:{node:node.name,triangleIndex:triangle,direction:direction.toArray(),beforeVertexNormals:ids.map(i=>new THREE.Vector3().fromBufferAttribute(old.attributes.normal,i).toArray()),afterVertexNormals:after.map(n=>n.toArray()),faceNormal:face.toArray(),beforeFacing,afterFacing,threshold:0.04,allNodeTrianglesMaximumNativeNormalError:maximumNormalError},
    depth:{samePlane:{input:slope,...samePlane,rawDepthSpanMetres:0.2},parallelLayer:{input:{...slope,sampleDepth:10.26},...parallelLayer}},
    limits:['Geometry and display calculations only; no ammunition/path/damage solver called.','No browser, GPU raster or screenshot acceptance.','Fitting tolerance applies to same-plane residual; sampled first-surface depth, unknown-cell and facing gates remain.']};
  old.dispose();surface.dispose();display.dispose();return result;
}

test('verified native body_front triangle 12 keeps geometric outward normals and slope fitting rejects a parallel layer',async()=>{
  const evidence=await collectDisplayEvidence();
  assert(Math.abs(evidence.normal.beforeFacing-(-0.2544648103445686))<1e-6);
  assert(Math.abs(evidence.normal.afterFacing-0.20513019131174234)<1e-6);
  assert.equal(evidence.depth.samePlane.projectedDepth,10.2);
  assert(evidence.depth.samePlane.tolerance<=0.12);
  assert.equal(evidence.depth.parallelLayer.matches,false);
});

test('HD geometric derivative normal with FrontFacing preserves front and back orientation without another mirror',()=>{
  const camera=new THREE.PerspectiveCamera(36,1,0.05,100);camera.position.set(8,3,10);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const vp=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),inverse=vp.clone().invert();
  const vertices=[new THREE.Vector3(0,0,0),new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0)];
  for(const points of [vertices,[vertices[0],vertices[2],vertices[1]]]) {
    const projected=points.map(p=>p.clone().applyMatrix4(vp)),a=projected[1].clone().sub(projected[0]),b=projected[2].clone().sub(projected[0]);
    const front=a.x*b.y-a.y*b.x>0,expected=new THREE.Vector3().crossVectors(points[1].clone().sub(points[0]),points[2].clone().sub(points[0])).normalize();
    const center=points[0].clone().add(points[1]).add(points[2]).multiplyScalar(1/3),pixel=center.clone().applyMatrix4(vp),plane=new THREE.Plane().setFromNormalAndCoplanarPoint(expected,center);
    const at=(x,y)=>new THREE.Ray(camera.position,new THREE.Vector3(x,y,0).applyMatrix4(inverse).sub(camera.position).normalize()).intersectPlane(plane,new THREE.Vector3());
    const epsilon=1e-4,dx=at(pixel.x+epsilon,pixel.y).sub(center),dy=at(pixel.x,pixel.y+epsilon).sub(center);
    const actual=new THREE.Vector3().crossVectors(dx,dy).normalize().multiplyScalar(front?1:-1);
    assert(actual.dot(expected)>1-1e-10);
    assert.equal(actual.dot(camera.position.clone().sub(center))>0,front);
  }
});
