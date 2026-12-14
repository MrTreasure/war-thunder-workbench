import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { compileCollision } from '../../previews/protection-result/geometry.mjs';
import { createEntrySpace } from '../../previews/protection-result/engine/entry-space.mjs';
import { armorPathVerdict } from '../../previews/protection-result/engine/armor-verdict.mjs';
import { separateSerialArmor } from '../../previews/protection-result/serial-armor.mjs';

function box(name,size,position=[0,0,0]) {
  const geometry=new THREE.BoxGeometry(...size);const p=geometry.attributes.position;
  const node={name,kind:'Mesh',behavior:1,positions:Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)]),indices:Array.from(geometry.index.array),
    transform:[[1,0,0],[0,1,0],[0,0,1],position]};geometry.dispose();return node;
}

test('closed envelopes and actual internal seeds delimit entry without requiring a direct module hit',()=>{
  const nodes=compileCollision([box('cls_body',[8,2,2]),box('skin',[8,2,2]),box('front',[0.1,2,2],[3,0,0]),box('rear',[0.1,2,2],[-3,0,0]),box('crew',[0.2,0.2,0.2],[0,0.6,0])]);
  const parts={skin:{internal:false},front:{internal:false},rear:{internal:false},crew:{internal:true}};
  const space=createEntrySpace(nodes,parts), boundary=space.boundary([5,0,0],[-1,0,0]);
  assert.equal(boundary.available,true);assert.equal(boundary.basis,'enclosed-connected-voxel-reconstruction');
  assert(boundary.distance>2.05&&boundary.distance<2.25,'entry follows the front wall, never a rear module');
  const analysis={status:'stopped',layers:[{members:[{node:'front'}],contact:{distance:1.95},penetrated:true},{members:[{node:'rear'}],contact:{distance:7.95},penetrated:false}]};
  assert.equal(armorPathVerdict(analysis,parts,boundary),'penetrated');
  const moduleRay=space.boundary([5,0.6,0],[-1,0,0]);
  assert(Math.abs(moduleRay.distance-boundary.distance)<0.05,'entry is stable whether or not a module is on the ray');
  const outside=space.boundary([5,3,0],[-1,0,0]);assert.equal(outside.distance,null);
  assert.equal(armorPathVerdict({...analysis,status:'path-penetrated',layers:analysis.layers.map(l=>({...l,penetrated:true}))},parts,outside),'unknown',
    'passing an exposed accessory without entering known interior does not authorize green');
  analysis.layers[0].penetrated=false;assert.equal(armorPathVerdict(analysis,parts,boundary),'stopped');
});

test('an open proxy cannot authorize reconstructed interior space',()=>{
  const proxy=box('cls_body',[8,2,2]);proxy.indices.splice(0,3);
  const nodes=compileCollision([proxy,box('crew',[0.2,0.2,0.2],[0,0.6,0])]);
  const boundary=createEntrySpace(nodes,{crew:{internal:true}}).boundary([5,0,0],[-1,0,0]);
  assert.equal(boundary.available,false);assert.equal(boundary.distance,null);
});

test('internal geometry overlapping thick armor cannot seed material as free space or cut entry early',()=>{
  const nodes=compileCollision([box('cls_body',[8,2,2]),box('skin',[8,2,2]),box('armor',[1,2,2],[3,0,0]),
    box('overlap',[0.1,0.1,0.1],[3,0,0]),box('crew',[0.2,0.2,0.2],[0,0.6,0])]);
  const parts={skin:{internal:false},armor:{internal:false,contactMode:'solid',kinetic:{ignoreSolidDimension:false}},overlap:{internal:true},crew:{internal:true}};
  const boundary=createEntrySpace(nodes,parts).boundary([5,0,0],[-1,0,0]);
  assert(boundary.distance>2.5&&boundary.distance<2.7,'one metre armor must be exited before any free-space boundary');
});

test('unused vertices and non-collision modules cannot authorize a sealed pocket in front of the main plate',()=>{
  const crew=box('crew',[0.2,0.2,0.2],[0,0.6,0]);crew.positions.push([3.4,-0.6,0]);
  const ghost={...box('ghost',[0.2,0.2,0.2],[3.4,0,0]),behavior:2};
  const nodes=compileCollision([box('cls_body',[8,2,2]),box('skin',[8,2,2]),box('front',[0.1,2,2],[3,0,0]),crew,ghost]);
  const parts={skin:{internal:false},front:{internal:false},crew:{internal:true},ghost:{internal:true}};
  const boundary=createEntrySpace(nodes,parts).boundary([5,0,0],[-1,0,0]);
  assert(boundary.distance>2.05&&boundary.distance<2.25);
  const analysis={status:'stopped',layers:[{members:[{node:'front'}],penetrated:false,contact:{distance:1.95}}]};
  assert.equal(armorPathVerdict(analysis,parts,boundary),'stopped');
  const group={status:'stopped',layers:[{members:[{node:'skin'}],penetrated:true,contact:{distance:1}},
    {members:[{node:'front'}],penetrated:false,contact:{distance:2.3},firstContactDistance:1.95}]};
  assert.equal(armorPathVerdict(group,parts,boundary),'stopped','a representative behind the boundary cannot hide an earlier group contact');
});

test('cross-section seams cannot merge successive entry planes met by the same ray',()=>{
  const source=[{ray:0,distance:1,exit:1.2},{ray:1,distance:1.01,exit:1.21},{ray:0,distance:1.15,exit:1.15},{ray:2,distance:1.16,exit:1.16}];
  const grouped=[{group:7,index:0,distance:1,exit:1.2,memberIndices:[0,1]},{group:7,index:2,distance:1,exit:1,memberIndices:[2,3]}];
  const result=separateSerialArmor(grouped,source);assert(result.every(row=>row.group<0));
  assert.deepEqual(result.map(row=>row.distance),[1,1.15]);
  const seamSource=[{ray:0,distance:1,exit:1},{ray:1,distance:1,exit:1}];
  const seam=[{group:1,index:0,distance:1,exit:1,memberIndices:[0]},{group:1,index:1,distance:1,exit:1,memberIndices:[1]}];
  assert.deepEqual(separateSerialArmor(seam,seamSource),seam);
});
