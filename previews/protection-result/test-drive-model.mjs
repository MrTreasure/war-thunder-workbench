// Arcade-only movement and animation state; all values are invented game tuning.
export const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
export function createDriveState() {
  return { x: 0, z: 0, yaw: 0, aimYaw: 0, pitch: 0.04, turretYaw: 0, speed: 0, scope: false, paused: false, cooldown: 0, shots: 0, hits: 0 };
}
export function angleDelta(from, to) { return Math.atan2(Math.sin(to - from), Math.cos(to - from)); }
export function stepDrive(state, input, elapsed) {
  const dt = Math.max(0, Math.min(Number.isFinite(elapsed) ? elapsed : 0, 0.05));
  if (state.paused) return state;
  const throttle = (input.forward ? 1 : 0) - (input.reverse ? 1 : 0);
  const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  state.speed += ((throttle * 8) - state.speed) * (1 - Math.exp(-dt * 3));
  state.yaw += turn * dt * 1.1 * (state.speed < -0.1 ? -1 : 1);
  state.x = Math.max(-70, Math.min(70, state.x + Math.sin(state.yaw) * state.speed * dt));
  state.z = Math.max(-70, Math.min(70, state.z + Math.cos(state.yaw) * state.speed * dt));
  const delta = angleDelta(state.turretYaw, state.aimYaw - state.yaw);
  state.turretYaw += Math.sign(delta) * Math.min(Math.abs(delta), dt * 1.7);
  state.cooldown = Math.max(0, state.cooldown - dt);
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
  return { turretNodes, gunNodes, turretPivot: pivot(turret), gunPivot: pivot(gun) };
}
