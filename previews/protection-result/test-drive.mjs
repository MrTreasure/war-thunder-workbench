import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import styles from './test-drive-style.mjs';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {inferTrackUvMotion} from './test-drive-tracks.mjs';
import {createDriveAudio} from './test-drive-audio.mjs';
import { createDriveState, stepDrive, lookDrive, classifyDriveNode, DRIVE_KEYS, scopeToggleForKey } from './test-drive-model.mjs';
export { driveRigFromNodes } from './test-drive-model.mjs';

/** Consumes a dedicated unbatched vehicle root and its geometries; materials/textures remain borrowed.
 * rig may supply the original turret/gun node groups and pivots, plus a display heading.
 * Coordinates/pivots describe the baked exterior mesh coordinate space, never collision/damage data.
 */
export function createTestDriveRig(vehicle, rig = {}) {
  vehicle.updateMatrixWorld(true);
  const root = new THREE.Group(), hull = new THREE.Group(), turret = new THREE.Group(), gun = new THREE.Group();
  root.add(hull, turret);
  const entries = [];
  vehicle.traverse(mesh => {
    if (!mesh.isMesh) return;
    const group = rig.nodeGroups?.[mesh.name] ?? (rig.gunNodes?.has(mesh.name) ? 'gun' : rig.turretNodes?.has(mesh.name) ? 'turret' : (rig.turretNodes || rig.gunNodes) ? 'hull' : classifyDriveNode(mesh.name));
    entries.push({ mesh, matrix: mesh.matrixWorld.clone(), group });
  });
  if (!entries.length) throw Error('试驾缺少独立外观网格');
  // All new geometries belong to this session. Dispose source geometries once after copying.
  const originals = new Set(entries.map(entry => entry.mesh.geometry));
  const turretBounds = new THREE.Box3();
  for (const entry of entries) {
    entry.mesh.geometry = entry.mesh.geometry.clone().applyMatrix4(entry.matrix);
    entry.mesh.position.set(0,0,0); entry.mesh.quaternion.identity(); entry.mesh.scale.set(1,1,1);
    entry.mesh.updateMatrix();
    if (entry.group === 'turret') { entry.mesh.geometry.computeBoundingBox(); turretBounds.union(entry.mesh.geometry.boundingBox); }
  }
  originals.forEach(geometry => geometry.dispose());
  const pivot = rig.turretPivot ? new THREE.Vector3(...rig.turretPivot) : turretBounds.isEmpty() ? new THREE.Vector3() : turretBounds.getCenter(new THREE.Vector3());
  turret.position.copy(pivot);
  const gunPivot = rig.gunPivot ? new THREE.Vector3(...rig.gunPivot) : pivot.clone();
  gun.position.copy(gunPivot).sub(pivot); turret.add(gun);
  for (const {mesh, group} of entries) {
    if (group === 'gun') { mesh.geometry.translate(-gunPivot.x,-gunPivot.y,-gunPivot.z); gun.add(mesh); }
    else if (group === 'turret') { mesh.geometry.translate(-pivot.x,-pivot.y,-pivot.z); turret.add(mesh); }
    else hull.add(mesh);
  }
  const moving = [], belts = [], privateMaterials = new Set(), privateTextures = new Set();
  const nativeNodes = new Map((rig.locomotion ?? []).map(node=>[node.name,node]));
  for(const {mesh} of entries) {
    if(mesh.parent!==hull)continue;
    if(/^track_[lr](?:_|$)/i.test(mesh.name)) {
      // Clone the complete material/texture set: scrolling never changes the viewer's shared maps.
      const source=mesh.material, material=source.clone();material.onBeforeCompile=source.onBeforeCompile;material.customProgramCacheKey=source.customProgramCacheKey;
      for(const key of ['map','normalMap','roughnessMap','metalnessMap','aoMap'])if(source[key]){const map=source[key].clone();map.wrapS=map.wrapT=THREE.RepeatWrapping;material[key]=map;privateTextures.add(map);}
      mesh.material=material;privateMaterials.add(material);hull.remove(mesh);root.add(mesh);
      belts.push({mesh,motion:inferTrackUvMotion(mesh.geometry),side:mesh.name.match(/(?:^|_)l(?:_|$)/i)?'left':'right',maps:[...privateTextures].filter(map=>Object.values(material).includes(map))});
    } else if(/(?:^|_)(?:wheel|roller|sprocket|idler|drive_wheel)(?:_|$)/i.test(mesh.name) && !/spare|decor/i.test(mesh.name)) {
      const node=nativeNodes.get(mesh.name);mesh.geometry.computeBoundingBox();const box=mesh.geometry.boundingBox;
      const pivot=node?.pivot?new THREE.Vector3(...node.pivot):box.getCenter(new THREE.Vector3());
      const wheel=new THREE.Group();wheel.position.copy(pivot);mesh.geometry.translate(-pivot.x,-pivot.y,-pivot.z);hull.remove(mesh);wheel.add(mesh);root.add(wheel);
      moving.push({group:wheel,side:pivot.z<0?'left':'right',radius:Math.max(.12,(box.max.y-box.min.y)/2),mesh});
    }
  }
  const geometry = new Set([...moving.map(item=>item.mesh.geometry),...belts.map(item=>item.mesh.geometry)]);
  for (const group of [hull, turret, gun]) {
    const batch = new Map();
    for (const object of [...group.children]) {
      if (!object.isMesh) continue;
      const list = batch.get(object.material) ?? [];
      list.push(object); batch.set(object.material, list);
    }
    for (const [material, list] of batch) {
      if (list.length < 2) { geometry.add(list[0].geometry); continue; }
      const merged = mergeGeometries(list.map(item => item.geometry), false);
      if (!merged) { for (const item of list) geometry.add(item.geometry); continue; }
      for (const item of list) { group.remove(item); item.geometry.dispose(); }
      geometry.add(merged);
      group.add(new THREE.Mesh(merged, material));
    }
  }
  const box = new THREE.Box3().setFromObject(root);
  // Display forward alignment only; it has no physical significance.
  const visual = new THREE.Group(); visual.rotation.y = rig.forwardYaw ?? -Math.PI / 2;
  visual.add(root); root.position.y = -box.min.y;
  const actor = new THREE.Group(); actor.add(visual);
  return { actor, turret, gun, runningGear:{wheels:moving.length,belts:belts.length},
    animate(state) {
      for(const wheel of moving)wheel.group.rotation.z=-(wheel.side==='left'?state.leftTravel:state.rightTravel)/wheel.radius;
      for(const belt of belts){const travel=belt.side==='left'?state.leftTravel:state.rightTravel;if(belt.motion)for(const map of belt.maps)map.offset[belt.motion.axis]=(travel*belt.motion.uvPerMeter)%1;}
    }, articulated: entries.some(entry => entry.group === 'turret'), estimated: !rig.turretPivot,
    dispose() { geometry.forEach(g => g.dispose());privateMaterials.forEach(m=>m.dispose());privateTextures.forEach(t=>t.dispose()); } };
}

export function startTestDrive(options) {
  const rollback=[];
  try {const session=mountTestDrive({...options,rollback});rollback.length=0;return session;}
  catch(error){for(const cleanup of rollback.reverse()){try{cleanup();}catch{}}throw error;}
}
function mountTestDrive({ host, vehicle, rig, tuning, onExit = () => {}, rollback }) {
  if (!host || !vehicle) throw Error('试驾需要场景容器和独立外观模型');
  const previousFocus = document.activeElement;
  const shell = document.createElement('dialog'); shell.className = 'wt-test-drive'; shell.setAttribute('aria-label','T-80UD 娱乐试驾');rollback.push(()=>{if(shell.open)shell.close();shell.remove();});
  const style = document.createElement('style'); style.textContent = styles; shell.append(style);
  const hud = document.createElement('div'); hud.className = 'wt-drive-hud';
  hud.innerHTML = `<div class="wt-drive-top"><div class="wt-drive-title"><small>ARCADE · TEST DRIVE</small>T-80UD / 试驾场</div><div class="wt-drive-actions"><button data-action="scope" aria-pressed="false">炮镜 Shift</button><button data-action="zoom" aria-pressed="false" disabled>变焦</button><button data-action="sound" aria-pressed="false">声音：关</button><button data-action="reset">重置 R</button><button data-action="pause">暂停 Esc</button><button data-action="exit">退出</button></div></div><div class="wt-drive-reticle" aria-hidden="true"></div><div class="wt-drive-status" role="status">移动鼠标瞄准 · 双击锁定鼠标 · Shift 切换炮镜</div><div class="wt-drive-bottom"><div class="wt-drive-readout"></div><div class="wt-drive-note">WASD 移动 · 移动鼠标转动炮塔 · 按住 C 自由观察<br>空格开火 · Shift 炮镜 · R 重置 · Esc 暂停<br>游戏参数参考 Wiki RB 完全体 · 转向/加速为网页调参<br>原创合成声音，非游戏原声</div></div>`;
  const scopeMask = document.createElement('div'); scopeMask.className = 'wt-drive-scope'; scopeMask.setAttribute('aria-hidden','true');scopeMask.innerHTML='<div class="wt-drive-optic"><i></i></div>';
  const touch = document.createElement('div'); touch.className = 'wt-drive-touch';
  touch.innerHTML = '<div class="wt-drive-pad" role="group" aria-label="拖动摇杆移动"></div><button class="wt-drive-fire" aria-label="游戏开火">开火</button><button class="wt-drive-touch-scope">炮镜</button>';
  shell.append(scopeMask,hud,touch);
  const renderer = new THREE.WebGLRenderer({ antialias: true });rollback.push(()=>{renderer.dispose();renderer.forceContextLoss();});
  const actorRig = createTestDriveRig(vehicle, rig);
  rollback.push(()=>actorRig.dispose());
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x53665b); renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label','试驾游戏画面，WASD 移动，空格开火，Shift 炮镜，Escape 暂停'); shell.prepend(canvas);
  const scene = new THREE.Scene();
  const room=new RoomEnvironment();let pmrem,environment;
  try{pmrem=new THREE.PMREMGenerator(renderer);environment=pmrem.fromScene(room,.04);}finally{room.dispose();pmrem?.dispose();}
  rollback.push(()=>environment.dispose());scene.environment=environment.texture;scene.environmentIntensity=.65;renderer.toneMappingExposure=.92;
  scene.fog = new THREE.Fog(0x53665b,45,150);
  const camera = new THREE.PerspectiveCamera(58,1,0.1,220);
  scene.add(new THREE.HemisphereLight(0xc9d6df,0x41423c,.65));
  const sun = new THREE.DirectionalLight(0xffefd8,2.3); sun.position.set(20,35,-10); scene.add(sun,actorRig.actor);
  const owned = [], materials = [];rollback.push(()=>{new Set(owned).forEach(g=>g.dispose());new Set(materials).forEach(m=>m.dispose());});
  function mesh(geometry, material, parent = scene) { owned.push(geometry); materials.push(material); const object = new THREE.Mesh(geometry,material); parent.add(object); return object; }
  const ground = mesh(new THREE.PlaneGeometry(170,170),new THREE.MeshStandardMaterial({color:0x526047,roughness:1})); ground.rotation.x=-Math.PI/2; ground.position.y=-0.02;
  const grid = new THREE.GridHelper(150,30,0x8b9479,0x647459); scene.add(grid); owned.push(grid.geometry); materials.push(grid.material);
  // Stylized game props: one box per target for arcade hit feedback, separate visual meshes.
  const targets = [], tracks = new THREE.MeshStandardMaterial({color:0x282d2a,roughness:.96});
  const propGeometry = {
    proxy: new THREE.BoxGeometry(2.9, 2.3, 4.3),
    hull: new THREE.BoxGeometry(2.5, .74, 3.9),
    belt: new THREE.BoxGeometry(.49, .63, 4.25),
    turret: new THREE.CylinderGeometry(.86, 1.1, .58, 8),
    tube: new THREE.CylinderGeometry(.07, .10, 1.65, 8),
  };
  for (let i = 0; i < 5; i++) {
    const target = mesh(propGeometry.proxy, new THREE.MeshBasicMaterial({ visible: false }));
    target.position.set((i - 2) * 8.5, 1.15, 25 + Math.abs(i - 2) * 6);
    target.userData.flash = 0;
    target.userData.hits = 0;
    const paint = new THREE.MeshStandardMaterial({ color: 0xb99654, roughness: .86 });
    target.userData.paint = paint;
    mesh(propGeometry.hull, paint, target).position.y = -.29;
    for (const side of [-1, 1]) mesh(propGeometry.belt, tracks, target).position.set(side * 1.24, -.80, 0);
    mesh(propGeometry.turret, paint, target).position.set(0, .39, -.28);
    const tube = mesh(propGeometry.tube, paint, target);
    tube.position.set(0, .45, -1.76); tube.rotation.x = Math.PI / 2;
    targets.push(target);
  }
  const flash = mesh(new THREE.SphereGeometry(.16,8,6),new THREE.MeshBasicMaterial({color:0xffdd83,transparent:true})); flash.visible=false;
  const state = createDriveState(), keys = new Set(), pointers = new Map();
  const readout = hud.querySelector('.wt-drive-readout'), status = hud.querySelector('.wt-drive-status');
  const scopeButton = hud.querySelector('[data-action=scope]'), zoomButton = hud.querySelector('[data-action=zoom]'), soundButton = hud.querySelector('[data-action=sound]'), pauseButton = hud.querySelector('[data-action=pause]');
  const abort = new AbortController();rollback.push(()=>abort.abort());const listen = (target,event,fn,options={}) => target.addEventListener(event,fn,{...options,signal:abort.signal});
  let disposed=false, requestFrame=true, snapCamera=true, frame=0, last=performance.now(), freeYaw=0, freePitch=0, flashTime=0, hudTime=0, audio=null, muted=true, pad=null, wasLocked=false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const direction = new THREE.Vector3(), desired = new THREE.Vector3(), focus = new THREE.Vector3(), viewTarget = new THREE.Vector3(), ray = new THREE.Raycaster();
  // The client config does not label the FOV axis; use its values as browser vertical framing.
  const { wideFov = 26, zoomFov = 14 } = tuning?.scope ?? {};
  function note(text) { status.textContent=text; }
  function clearInput() { keys.clear(); for(const id of pointers.keys()){try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);}catch{}} pointers.clear(); if(pad){try{padElement.releasePointerCapture(pad.id);}catch{}} pad=null; freeYaw=0; freePitch=0; }
  function exitLock() { if(document.pointerLockElement===canvas) document.exitPointerLock(); }
  function pause(value=true) { state.paused=value; clearInput(); if(value) exitLock(); pauseButton.textContent=value?'继续':'暂停 Esc'; note(value?'已暂停 · 点击继续':'WASD 移动 · 空格开火 · Shift 炮镜'); audio?.setActive(!value&&!muted); }
  function updateScopeControls() {
    shell.dataset.scope = String(state.scope);
    scopeButton.setAttribute('aria-pressed', String(state.scope));
    zoomButton.disabled = !state.scope;
    zoomButton.setAttribute('aria-pressed', String(state.scope && state.zoomed));
    zoomButton.textContent = state.scope && state.zoomed ? '缩小视野' : '放大视野';
  }
  function setScope() {
    state.scope = !state.scope;
    requestFrame = snapCamera = true;
    updateScopeControls();
  }
  function setZoom() {
    if (!state.scope) return;
    state.zoomed = !state.zoomed;
    requestFrame = snapCamera = true;
    updateScopeControls();
  }
  function sound() {
    muted=!muted;
    if(!muted&&!audio){try{audio=createDriveAudio();}catch{muted=true;note('合成音频设备暂不可用');}}
    audio?.setActive(!muted&&!state.paused);
    soundButton.textContent=muted?'声音：关':'合成声音：开';soundButton.setAttribute('aria-pressed',String(!muted));
  }
  function fire() {
    if(state.paused || state.cooldown>0) return;
    state.cooldown=.65; state.shots++; flashTime=.1;
    ray.setFromCamera(new THREE.Vector2(0,0),camera);
    const hit=ray.intersectObjects(targets,false).find(item=>item.object.visible && item.object.userData.hits < 3);
    if(hit && hit.distance<110) { hit.object.userData.hits++; hit.object.userData.flash=.4; state.hits++; note(hit.object.userData.hits>=3?'靶车击毁 · 数秒后重置':'命中靶车'); }
    else note('未命中靶车');
    flash.position.copy(actorRig.actor.position).add(new THREE.Vector3(Math.sin(state.yaw+state.turretYaw)*3.8,1.8,Math.cos(state.yaw+state.turretYaw)*3.8));
    if(!muted)audio?.shot(state.scope);
  }

  function reset() { Object.assign(state,createDriveState()); clearInput(); updateScopeControls(); requestFrame = snapCamera = true; targets.forEach(t=>{t.visible=true;t.scale.setScalar(1);t.userData.hits=0;t.userData.flash=0;t.userData.reset=0;}); pause(false); }
  listen(hud,'click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='exit') { dispose(); onExit(); } if(action==='reset') reset(); if(action==='scope') setScope(); if(action==='zoom')setZoom(); if(action==='pause') pause(!state.paused); if(action==='sound') sound(); if(action && action!=='exit' && !state.paused)canvas.focus();});
  listen(touch.querySelector('.wt-drive-fire'),'pointerdown',event=>{event.preventDefault();fire();});
  listen(touch.querySelector('.wt-drive-touch-scope'),'click',setScope);
  listen(canvas,'dblclick',()=>{if(!state.paused) {try {canvas.requestPointerLock?.()?.catch(()=>note('鼠标锁定不可用，仍可移动鼠标瞄准'));} catch {note('移动鼠标瞄准');}}});
  listen(canvas,'pointerdown',event=>{ if(event.button!==0)return; if(state.paused) {pause(false);return;} canvas.focus(); if(document.pointerLockElement===canvas){fire();return;} canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY}); });
  listen(canvas,'pointermove',event=>{
    if(state.paused)return;
    const point=pointers.get(event.pointerId), locked=document.pointerLockElement===canvas;
    if(!locked && !point && event.pointerType!=='mouse')return;
    const dx=locked||!point?event.movementX:event.clientX-point.x, dy=locked||!point?event.movementY:event.clientY-point.y;
    if(point){point.x=event.clientX;point.y=event.clientY;}
    if(keys.has('KeyC')) {freeYaw-=dx*.003;freePitch=Math.max(-.3,Math.min(.8,freePitch+dy*.003));}
    else lookDrive(state,dx,dy,state.scope?.0012:.003);
  });
  listen(canvas,'pointerup',event=>{const point=pointers.get(event.pointerId);pointers.delete(event.pointerId);if(point && event.pointerType==='mouse' && Math.hypot(event.clientX-point.startX,event.clientY-point.startY)<5)fire();});
  for(const event of ['pointercancel','lostpointercapture']) listen(canvas,event,e=>pointers.delete(e.pointerId));
  const padElement=touch.querySelector('.wt-drive-pad');
  listen(padElement,'pointerdown',e=>{if(pad)return;e.preventDefault();padElement.setPointerCapture(e.pointerId);pad={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,dy:0};});
  listen(padElement,'pointermove',e=>{if(pad?.id===e.pointerId){pad.dx=(e.clientX-pad.x)/45;pad.dy=(e.clientY-pad.y)/45;}});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(padElement,event,e=>{if(pad?.id===e.pointerId)pad=null;});
  listen(window,'keydown',event=>{
    if(event.target instanceof Element && event.target.closest('button,input,select,textarea'))return;
    if(!shell.contains(document.activeElement) && document.pointerLockElement!==canvas)return;
    if(['ShiftLeft','ShiftRight','KeyV'].includes(event.code)){event.preventDefault();if(scopeToggleForKey(event.code,event.repeat,keys))setScope();return;}
    if(DRIVE_KEYS.has(event.code)){event.preventDefault();keys.add(event.code);return;}
    if(event.repeat)return;
    if(['Space','KeyV','KeyR','Escape'].includes(event.code))event.preventDefault();
    if(event.code==='Space')fire();if(event.code==='KeyR')reset();if(event.code==='Escape')pause(!state.paused);
  });
  listen(shell, 'cancel', event => { event.preventDefault(); pause(!state.paused); });
  listen(window,'keyup',event=>keys.delete(event.code));
  listen(window,'blur',()=>pause());
  listen(document,'visibilitychange',()=>{if(document.hidden)pause();});
  listen(document,'pointerlockchange',()=>{const locked=document.pointerLockElement===canvas;if(wasLocked&&!locked)pause();wasLocked=locked;});
  listen(canvas,'wheel',event=>{if(state.scope){event.preventDefault();state.zoomed=event.deltaY<0;requestFrame=true;}},{passive:false});
  listen(canvas,'contextmenu',event=>event.preventDefault());
  const resize=new ResizeObserver(()=>{const w=Math.max(1,shell.clientWidth),h=Math.max(1,shell.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();requestFrame=true;});resize.observe(shell);rollback.push(()=>resize.disconnect());
  function tick(now) {
    if(disposed)return;
    const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;
    stepDrive(state,{forward:keys.has('KeyW')||(pad?.dy<-.2),reverse:keys.has('KeyS')||(pad?.dy>.2),left:keys.has('KeyA')||(pad?.dx<-.2),right:keys.has('KeyD')||(pad?.dx>.2)},dt,tuning);
    actorRig.actor.visible=!state.scope;actorRig.actor.position.set(state.x,0,state.z);actorRig.actor.rotation.y=state.yaw;actorRig.turret.rotation.y=state.turretYaw;actorRig.gun.rotation.z=-state.gunPitch;actorRig.animate(state);
    if(!(keys.has('KeyC'))) {const k=1-Math.exp(-dt*7);freeYaw*=1-k;freePitch*=1-k;}
    const yaw=state.scope?state.yaw+state.turretYaw:state.aimYaw+freeYaw,pitch=state.scope?state.gunPitch:state.pitch+freePitch;
    direction.set(Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    focus.set(state.x,2,state.z);
    if(state.scope) {desired.copy(focus).addScaledVector(direction,3.9);desired.y=Math.max(.7,desired.y);}
    else {desired.copy(focus).addScaledVector(direction,-10);desired.y=Math.max(2,desired.y+3);}
    const smooth = reduced || snapCamera ? 1 : 1 - Math.exp(-dt * 9);
    camera.position.lerp(desired, smooth);
    const fov = state.scope ? (state.zoomed ? zoomFov : wideFov) : 58;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    viewTarget.copy(state.scope ? camera.position : focus).addScaledVector(direction, 25);
    camera.lookAt(viewTarget);
    snapCamera = false;
    if(!state.paused){flashTime=Math.max(0,flashTime-dt);for(const target of targets){target.userData.flash=Math.max(0,target.userData.flash-dt);target.userData.paint.emissive.setHex(target.userData.flash?0x8b4a12:0);if(target.userData.hits>=3){target.userData.reset=(target.userData.reset||0)+dt;target.scale.y=Math.max(.12,target.scale.y-dt*2);if(target.userData.reset>4){target.scale.setScalar(1);target.userData.hits=0;target.userData.reset=0;}}}}
    flash.visible=flashTime>0&&!reduced;
    if(audio&&!muted&&!state.paused)audio.update(state.speed,state.turnRate,now);
    if(now-hudTime>100){hudTime=now;readout.textContent=`${state.scope?'炮镜':'第三人称'} · ${state.speed<-.1?'倒车':'前进'} ${Math.abs(state.speed*3.6).toFixed(0)} km/h\n命中 ${state.hits} · 发射 ${state.shots} · ${state.cooldown>0?'冷却中':'就绪'}`;}
    if (!state.paused || requestFrame || camera.position.distanceToSquared(desired) > 0.002) renderer.render(scene,camera);
    requestFrame = false;
    frame=requestAnimationFrame(tick);
  }
  function dispose() {
    if(disposed)return;disposed=true;cancelAnimationFrame(frame);abort.abort();resize.disconnect();exitLock();clearInput();
    audio?.dispose();audio=null;
    actorRig.dispose();environment.dispose();new Set(owned).forEach(g=>g.dispose());new Set(materials).forEach(m=>m.dispose());renderer.dispose();renderer.forceContextLoss();shell.close();shell.remove();if(previousFocus instanceof HTMLElement && previousFocus.isConnected)previousFocus.focus();
  }
  updateScopeControls(); host.append(shell);shell.showModal();
  note(actorRig.articulated?`试驾场 · ${actorRig.estimated?'炮塔中心为视觉估计':'已配置视觉炮塔中心'} · 双击锁定鼠标`:'当前模型未识别炮塔节点，暂显示车体驾驶');
  camera.position.set(0,5,-10);canvas.focus();frame=requestAnimationFrame(tick);
  return {dispose,pause,reset,state};
}
