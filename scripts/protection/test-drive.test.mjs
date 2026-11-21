import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createDriveState,stepDrive,lookDrive,angleDelta,classifyDriveNode,driveRigFromNodes} from '../../previews/protection-result/test-drive-model.mjs';
import {createTestDriveRig} from '../../previews/protection-result/test-drive.mjs';

test('invented movement remains frame independent and bounded after suspended frame',()=>{
  const a=createDriveState(),b=createDriveState();
  for(let i=0;i<120;i++)stepDrive(a,{forward:true},1/60);
  for(let i=0;i<240;i++)stepDrive(b,{forward:true},1/120);
  assert.ok(Math.abs(a.z-b.z)<.05);
  const before=a.z;stepDrive(a,{forward:true},1000);assert.ok(a.z-before<.41);
  a.x=70;a.yaw=Math.PI/2;stepDrive(a,{forward:true},.05);assert.equal(a.x,70);
});
test('pause blocks movement and look; invalid elapsed cannot poison state',()=>{
  const a=createDriveState();a.paused=true;const snapshot={...a};
  stepDrive(a,{forward:true,left:true},1);lookDrive(a,100,100);assert.deepEqual(a,snapshot);
  a.paused=false;stepDrive(a,{forward:true},NaN);assert.ok(Object.values(a).every(value=>typeof value!=='number'||Number.isFinite(value)));
});
test('turret takes shortest animated path and does not jump when hull turns',()=>{
  assert.ok(Math.abs(angleDelta(Math.PI-.1,-Math.PI+.1)-.2)<1e-10);
  const a=createDriveState();a.aimYaw=2;stepDrive(a,{left:true},.05);assert.ok(a.turretYaw>0&&a.turretYaw<=.0851);
  lookDrive(a,1e5,1e5);assert.equal(a.pitch,.65);
});
test('rig preserves rest geometry, explicit hierarchy and borrowed materials',()=>{
  const root=new THREE.Group(), material=new THREE.MeshBasicMaterial();let materialDisposals=0,sourceDisposals=0,ownedDisposals=0;
  material.addEventListener('dispose',()=>materialDisposals++);
  for(const [name,x,y] of [['body',0,1],['detail_tower',0,2],['detail_pipe',3,2]]){
    const geometry=new THREE.BoxGeometry(1,1,1);geometry.translate(x,y,0);geometry.addEventListener('dispose',()=>sourceDisposals++);
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;root.add(mesh);
  }
  const rig=createTestDriveRig(root,{turretNodes:new Set(['detail_tower']),gunNodes:new Set(['detail_pipe']),turretPivot:[0,2,0],gunPivot:[1,2,0],forwardYaw:0});
  assert.equal(sourceDisposals,3);assert.equal(rig.turret.children.find(n=>n.name==='detail_tower')?.name,'detail_tower');
  assert.equal(rig.gun.children[0].name,'detail_pipe');assert.equal(rig.gun.parent,rig.turret);assert.equal(rig.estimated,false);
  rig.actor.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(rig.gun.children[0]);assert.ok(Math.abs(box.getCenter(new THREE.Vector3()).x-3)<1e-6);
  rig.actor.traverse(n=>{if(n.isMesh)n.geometry.addEventListener('dispose',()=>ownedDisposals++);});rig.dispose();assert.equal(ownedDisposals,3);assert.equal(materialDisposals,0);
});
test('fallback node grouping remains explicitly visual',()=>{
  assert.equal(classifyDriveNode('gun_barrel'),'gun');assert.equal(classifyDriveNode('turret_skin'),'turret');assert.equal(classifyDriveNode('body'),'hull');
});

test('native node ancestry keeps turret attachments and gun descendants apart', () => {
  const nodes = [
    { name: '', parent: null, pivot: [0, 0, 0] },
    { name: 'bone_turret', parent: 0, pivot: [0, 1.5, 0] },
    { name: 'bone_gun', parent: 1, pivot: [.99, 1.7, -.01] },
    { name: 'gun_barrel', parent: 2, pivot: [2.4, 1.7, -.01] },
    { name: 'turret_attachment', parent: 1, pivot: [-.5, 1.7, .1] },
    { name: 'front_hatch', parent: 0, pivot: [1.1, 1, 0] },
  ];
  const rig = driveRigFromNodes(nodes);
  assert.deepEqual([...rig.turretNodes], ['bone_turret', 'turret_attachment']);
  assert.deepEqual([...rig.gunNodes], ['bone_gun', 'gun_barrel']);
  assert.deepEqual(rig.gunPivot, [.99, 1.7, -.01]);
  assert.throws(() => driveRigFromNodes(nodes.map((node, i) => i === 2 ? { ...node, parent: 0 } : node)), /子节点/);
});

test('provided game display caps distinguish reverse and limit turret animation',()=>{
  const a=createDriveState(),tuning={maxForwardKmh:36,maxReverseKmh:3.6,turretHorizontalDegS:15,turretVerticalDegS:3};
  for(let i=0;i<1000;i++)stepDrive(a,{reverse:true},.05,tuning);
  assert.equal(a.speed,-1);a.aimYaw=2;a.pitch=.3;const before=a.turretYaw,oldPitch=a.gunPitch;
  stepDrive(a,{},.05,tuning);assert.ok(a.turretYaw-before<=15*Math.PI/180*.05+.00001);assert.ok(a.gunPitch-oldPitch<=3*Math.PI/180*.05+.00001);
});

test('separate wheel and track instances animate without mutating borrowed maps',async()=>{
  const {inferTrackUvMotion}=await import('../../previews/protection-result/test-drive-tracks.mjs');
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,2,0,0,0,0,.04,2,0,.04],3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,.02,1,.02],2));geometry.setIndex([0,1,2,1,3,2]);
  const inferred=inferTrackUvMotion(geometry);assert.equal(inferred.axis,'x');assert.equal(inferred.uvPerMeter,.5);
  const source=new THREE.Group(),texture=new THREE.Texture(),material=new THREE.MeshStandardMaterial({map:texture});let sourceMapDisposes=0;texture.addEventListener('dispose',()=>sourceMapDisposes++);
  const track=new THREE.Mesh(geometry,material);track.name='track_l';source.add(track);
  const wheel=new THREE.Mesh(new THREE.BoxGeometry(.8,.8,.15),material);wheel.geometry.translate(1,.5,-1);wheel.name='wheel_l_01';source.add(wheel);
  const rig=createTestDriveRig(source,{locomotion:[{name:'wheel_l_01',pivot:[1,.5,-1]}]});assert.deepEqual(rig.runningGear,{wheels:1,belts:1});
  const state=createDriveState();state.leftTravel=1;state.rightTravel=-1;rig.animate(state);
  const belt=rig.actor.getObjectByName('track_l');assert.notEqual(belt.material,material);assert.notEqual(belt.material.map,texture);assert.equal(texture.offset.x,0);assert.equal(belt.material.map.offset.x,.5);
  const pivot=rig.actor.getObjectByName('wheel_l_01').parent;assert.ok(pivot.rotation.z<0);rig.dispose();assert.equal(sourceMapDisposes,0);
});

test('pivot turning counter-rotates tracks and pause freezes running-gear travel',()=>{
  const state=createDriveState();stepDrive(state,{left:true},.05);assert.ok(state.leftTravel<0);assert.ok(state.rightTravel>0);
  const before=[state.leftTravel,state.rightTravel];state.paused=true;stepDrive(state,{forward:true,right:true},.05);assert.deepEqual([state.leftTravel,state.rightTravel],before);
});

test('Shift scope is a single toggle per press and dual-Shift chord does not bounce',async()=>{
  const {scopeToggleForKey}=await import('../../previews/protection-result/test-drive-model.mjs');const held=new Set();
  assert.equal(scopeToggleForKey('ShiftLeft',false,held),true);assert.equal(scopeToggleForKey('ShiftLeft',true,held),false);assert.equal(scopeToggleForKey('ShiftLeft',false,held),false);
  assert.equal(scopeToggleForKey('ShiftRight',false,held),false);held.delete('ShiftLeft');held.delete('ShiftRight');assert.equal(scopeToggleForKey('ShiftRight',false,held),true);
  held.clear();assert.equal(scopeToggleForKey('ShiftLeft',false,held),true);assert.equal(scopeToggleForKey('KeyC',false,held),false);
});
