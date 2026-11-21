// Game movement and animation state; vehicle caps are supplied separately from browser steering defaults.
export const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC']);
export function createDriveState() {
  return { x: 0, z: 0, yaw: 0, aimYaw: 0, pitch: 0.04, turretYaw: 0, speed: 0, turnRate: 0, gunPitch: 0.04, leftTravel: 0, rightTravel: 0, scope: false, zoomed: false, paused: false, cooldown: 0, shots: 0, hits: 0 };
}
export function angleDelta(from, to) { return Math.atan2(Math.sin(to - from), Math.cos(to - from)); }
// Fallback values are generic webpage-game tuning. Vehicle-specific caps are supplied with provenance.
export const DEFAULT_DRIVE_TUNING = Object.freeze({maxForwardKmh:28.8,maxReverseKmh:12,turretHorizontalDegS:30,turretVerticalDegS:10,acceleration:2.4,braking:5,turnRate:0.58,trackSpan:2.7});
export function stepDrive(state, input, elapsed, tuning = DEFAULT_DRIVE_TUNING) {
  const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.05));
  if (state.paused) return state;
  const t = {...DEFAULT_DRIVE_TUNING,...tuning};
  const throttle = (input.forward ? 1 : 0) - (input.reverse ? 1 : 0);
  const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const target = throttle > 0 ? t.maxForwardKmh / 3.6 : throttle < 0 ? -t.maxReverseKmh / 3.6 : 0;
  const previousSpeed=state.speed;
  const braking = !throttle || (Math.abs(state.speed)>.01 && Math.sign(target) !== Math.sign(state.speed));
  const deltaSpeed = target - state.speed;
  state.speed += Math.sign(deltaSpeed) * Math.min(Math.abs(deltaSpeed), (braking ? t.braking : t.acceleration) * dt);
  // Arcade steering envelope: heavier at speed; no claim of original game vehicle physics.
  const desiredTurn = turn * t.turnRate / (1 + Math.abs(state.speed) * .055) * (state.speed < -.1 ? -1 : 1);
  state.turnRate += (desiredTurn-state.turnRate)*(1-Math.exp(-dt*5));
  state.yaw += state.turnRate*dt;
  const distance = (previousSpeed+state.speed)*.5*dt;
  state.leftTravel += distance - state.turnRate*t.trackSpan*.5*dt;
  state.rightTravel += distance + state.turnRate*t.trackSpan*.5*dt;
  state.x = Math.max(-70, Math.min(70, state.x + Math.sin(state.yaw)*distance));
  state.z = Math.max(-70, Math.min(70, state.z + Math.cos(state.yaw)*distance));
  const delta = angleDelta(state.turretYaw,state.aimYaw-state.yaw);
  state.turretYaw += Math.sign(delta)*Math.min(Math.abs(delta),dt*t.turretHorizontalDegS*Math.PI/180);
  const pitchDelta = state.pitch-state.gunPitch;
  state.gunPitch += Math.sign(pitchDelta)*Math.min(Math.abs(pitchDelta),dt*t.turretVerticalDegS*Math.PI/180);
  state.cooldown = Math.max(0,state.cooldown-dt);
  return state;
}
export function lookDrive(state, dx, dy, sensitivity = 0.003) {
  if (state.paused || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  state.aimYaw -= dx * sensitivity;
  state.pitch = Math.max(-0.25, Math.min(0.65, state.pitch + dy * sensitivity));
}
export function classifyDriveNode(name) {
  if (/(?:gun|cannon|barrel)/i.test(name) && !/(?:machine|mg_|_mg)/i.test(name)) return 'gun';
  if (/turret|mantlet/i.test(name)) return 'turret';
  return 'hull';
}

// The decoder returns baked positions and pivots in the same display space.
export function driveRigFromNodes(nodes) {
  if (!Array.isArray(nodes)) throw Error('模型缺少试驾节点');
  const turret = nodes.findIndex(node => node.name === 'bone_turret');
  const gun = nodes.findIndex(node => node.name === 'bone_gun');
  const pivot = index => nodes[index]?.pivot;
  if (![pivot(turret), pivot(gun)].every(value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite))) {
    throw Error('模型缺少炮塔或炮管转轴');
  }
  const turretNodes = new Set(), gunNodes = new Set();
  function classify(index) {
    const visited = new Set();
    while (Number.isInteger(index) && nodes[index] && !visited.has(index)) {
      if (index === gun) return gunNodes;
      if (index === turret) return turretNodes;
      visited.add(index);
      index = nodes[index].parent;
    }
    return null;
  }
  if (classify(nodes[gun].parent) !== turretNodes) throw Error('炮管不是炮塔的子节点');
  for (const [index, node] of nodes.entries()) if (node.name) classify(index)?.add(node.name);
  const locomotion = nodes.filter(node => /(?:^|_)(?:wheel|roller|sprocket|idler|drive_wheel|track)(?:_|$)/i.test(node.name) && Array.isArray(node.pivot)).map(node=>({name:node.name,pivot:node.pivot}));
  return { turretNodes, gunNodes, turretPivot: pivot(turret), gunPivot: pivot(gun), locomotion };
}

export function scopeToggleForKey(code, repeat, held) {
  if (!['ShiftLeft','ShiftRight','KeyV'].includes(code)) return false;
  if (repeat || held.has(code)) return false;
  const otherShiftHeld = held.has('ShiftLeft') || held.has('ShiftRight');
  held.add(code);
  return code === 'KeyV' || !otherShiftHeld;
}
