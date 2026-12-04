import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMission } from './generate.mjs';
import { parse, write, child, value, values } from './blk.mjs';

const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
const configs = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
const policies = JSON.parse(await readFile(new URL('../../data/cas-ai-policies.json', import.meta.url)));

// This deliberately interprets generated BLK, not the JS planning functions.
// Areas and deaths are injected facts. It does not implement movement, combat,
// visibility, engine scheduling, or prove game compatibility.
function simulation(difficulty, currentRoutes = false) {
  // Retain legacy multi-leg FSM scenarios while checking the reported route
  // regression separately against the actual current distributed policy.
  const registry = currentRoutes ? policies : { ...policies, routeMode: 'legacy-checkpoints' };
  const result = createMission(scene, configs, difficulty, registry), nodes = parse(write(result.nodes)), root = { children: nodes };
  const vars = Object.fromEntries(child(root, 'variables').children.map(n => [n.name, n.value]));
  const triggers = new Map(child(root, 'triggers').children.filter(n => n.children).map(n => [n.name, n]));
  const dead = new Set(), aliveOverrides = new Map(), locations = new Map(), commands = [];
  const isAlive = id => aliveOverrides.has(id) ? aliveOverrides.get(id) : !dead.has(id);
  const resolveArea = target => typeof target === 'string' && target.startsWith('@') ? vars[target.slice(1)] : target;
  const condition = n => {
    if (n.name === 'varCompareInt') {
      const x = vars[value(n, 'var_value')], y = value(n, 'value');
      return ({ equal: x === y, more: x > y, less: x < y, notMore: x <= y, notEqual: x !== y })[value(n, 'comparasion_func')];
    }
    if (n.name === 'unitWhenInArea') return values(n, 'object').some(id => isAlive(id) && locations.get(id)?.has(resolveArea(value(n, 'target'))));
    throw new Error(`Unsupported simulated condition ${n.name}`);
  };
  const action = n => {
    const get = k => value(n, k);
    if (n.name === 'varSetInt') vars[get('var')] = get('value');
    else if (n.name === 'varSetString') vars[get('var')] = get('value');
    else if (n.name === 'varModify') { assert.equal(get('operator'), 'add'); vars[get('var')] += get('value'); }
    else if (n.name === 'getUnitsCount') {
      assert(['isKilled', 'isAlive'].includes(get('target_type')));
      vars[get('var')] = values(n, 'target').filter(id => get('target_type') === 'isKilled' ? dead.has(id) : isAlive(id)).length;
    }
    else if (n.name === 'triggerActivate') run(get('target'));
    else if (n.name === 'unitSetProperties' && get('move_type') === 'stand') commands.push({ id: get('object'), kind: 'stand', target: get('target'), speed: get('speed') });
    else if (n.name === 'unitMoveTo') commands.push({ id: get('object'), kind: 'navmesh', target: resolveArea(get('target')), speed: get('speed') });
    else if (n.name === 'unitAttackTarget') commands.push({ id: get('object'), kind: 'attack' });
    else if (['playHint', 'missionMarkAsRespawnPoint', 'missionMarkAsWaypoint', 'unitSetProperties'].includes(n.name)) return;
    else throw new Error(`Unsupported simulated action ${n.name}`);
  };
  const run = name => {
    const n = triggers.get(name); assert(n, `Missing trigger ${name}`);
    for (const item of child(n, child(n, 'conditions').children.every(condition) ? 'actions' : 'else_actions').children) action(item);
  };
  run('initialize'); commands.length = 0;
  const tick = () => { commands.length = 0; run('tactical_tick'); return [...commands]; };
  return { manifest: result.manifest, vars, dead, aliveOverrides, locations, commands, triggers, tick };
}

test('confirmed live replacement resumes despite historical killed counts; dead/inactive slots stay gated', () => {
  const s = simulation('standard'), u = 'tank_1_1';
  s.tick();
  s.dead.add(u); // Killed count deliberately remains set for the rest of the test.
  assert.equal(s.tick().some(command => command.id === u), false);
  assert.equal(s.vars[`${u}_dead`], 1);
  // Model the respawn module resetting this unit's FSM, then a real live birth.
  for (const field of ['phase', 'leg', 'command', 'launch_elapsed', 'pause_elapsed', 'inside_b', 'outside_b_elapsed']) s.vars[`${u}_${field}`] = 0;
  s.aliveOverrides.set(u, true);
  assert.deepEqual(s.tick().filter(command => command.id === u).map(command => [command.kind, command.target]), [['navmesh', `${u}_checkpoint_0`]]);
  assert.equal(s.vars[`${u}_dead`], 0);
  s.tick(); assert.equal(s.vars[`${u}_dead`], 0, 'Every sample normalizes a live replacement');
  s.aliveOverrides.set(u, false);
  assert.equal(s.tick().some(command => command.id === u), false);
  assert.equal(s.vars[`${u}_dead`], 1, 'Real death still retains killed status');
  s.dead.delete(u); // Inactive is neither killed nor alive.
  s.vars[`${u}_phase`] = 0; s.vars[`${u}_command`] = 0;
  assert.equal(s.tick().some(command => command.id === u), false);
});

test('reported formation regression: individual fronts and targets stay split; only eligible flank support retasks to B', () => {
  const s = simulation('introduction', true), firstMoves = new Map();
  for (let tick = 0; tick < 24; tick++) for (const command of s.tick()) if (command.kind === 'navmesh' && !firstMoves.has(command.id)) firstMoves.set(command.id, command.target);
  assert.equal(firstMoves.size, 32);
  assert.equal(new Set(firstMoves.values()).size, 32, 'Vehicles must not share one destination at B');
  for (const team of [1, 2]) {
    const units = s.manifest.groundUnits.filter(unit => unit.team === team);
    assert.deepEqual(Object.fromEntries(['A','B','C'].map(id => [id, units.filter(unit => unit.homeObjective === id).length])), {A:5,B:6,C:5});
  }
  const support = s.manifest.groundUnits.find(unit => unit.team === 1 && unit.supportToB);
  const holder = s.manifest.groundUnits.find(unit => unit.team === 1 && unit.homeObjective !== 'B' && !unit.supportToB);
  s.locations.set(support.id, new Set([support.homeAreaId]));
  s.tick(); assert.equal(s.vars[`${support.id}_phase`], 3);
  const group = s.manifest.tactics.groups.find(group => group.id === support.groupId);
  s.vars.hold_b = group.recaptureHoldSeconds;
  const retask = s.tick().filter(command => command.id === support.id && command.kind === 'navmesh');
  assert.deepEqual(retask.map(command => command.target), [support.supportAreaId]);
  assert.equal(s.vars[holder.targetVariable], holder.homeAreaId, 'Dedicated flank holders stay on their front');
});

test('fixed initial force, three groups per side, native disabled callbacks and distinct area movement action', () => {
  for (const difficulty of ['introduction', 'standard', 'pressure']) {
    const s = simulation(difficulty), groups = s.manifest.tactics.groups;
    assert.equal(groups.length, 6);
    for (const team of [1, 2]) assert.deepEqual(groups.filter(g => g.team === team).map(g => g.members.length), difficulty === 'introduction' ? [5, 5, 6] : difficulty === 'pressure' ? [5, 5, 4] : [5, 5, 5]);
    for (const [id, trig] of s.triggers) {
      if (/^(?:tank_|team\d_)/.test(id)) {
        assert.equal(value(trig, 'is_enabled'), false);
        assert.equal(child(trig, 'events').children[0]?.name, 'periodicEvent');
      }
      for (const branch of ['actions', 'else_actions']) assert(!child(trig, branch).children.some(a => a.name === 'wait'));
      const actions = child(trig, 'actions').children;
      for (const [index, action] of actions.entries()) {
        if (action.name === 'triggerActivate') assert.equal(value(action, 'after_activation'), 'disable');
        if (action.name !== 'unitMoveTo') continue;
        const restore = actions[index - 1];
        assert.equal(restore.name, 'unitSetProperties');
        assert.equal(value(restore, 'object'), value(action, 'object'));
        assert.equal(value(restore, 'move_type'), 'navmesh');
        assert.equal(value(restore, 'target'), undefined);
        assert.equal(value(action, 'follow_target'), false);
        assert(value(action, 'speed') > 0);
      }
    }
    assert.equal(s.manifest.defenseUnits.length, difficulty === 'introduction' ? 0 : difficulty === 'pressure' ? 4 : 2);
  }
});

test('a move command is not arrival; explicit combat begins while halted before B and never overwrites movement', () => {
  const s = simulation('standard'), u = 'tank_1_1';
  const first = s.tick().filter(x => x.id === u);
  assert.deepEqual(first.map(x => x.kind), ['navmesh']);
  assert.equal(s.vars[`${u}_phase`], 1);
  assert.equal(s.vars[`${u}_leg`], 0);
  assert.equal(s.tick().filter(x => x.id === u).length, 0);
  s.locations.set(u, new Set([`${u}_checkpoint_0`]));
  s.tick();
  assert.equal(s.vars[`${u}_phase`], 2);
  assert.equal(s.commands.some(x => x.id === u && x.kind === 'attack'), true);
  assert.equal(s.tick().filter(x => x.id === u && x.kind === 'attack').length, 0);
});

test('casualty regroup preempts retake, resumes saved A/C leg, then one explicit retake replaces target', () => {
  const s = simulation('standard'), group = s.manifest.tactics.groups.find(g => g.team === 1 && g.role === 'mobile');
  const u = group.members[2], final = s.manifest.groundUnits.find(x => x.id === u).finalLeg;
  assert.equal(final, 2);
  s.vars[`${group.id}_state`] = 1;
  for (const id of group.members) Object.assign(s.vars, { [`${id}_phase`]: 1, [`${id}_leg`]: 1, [`${id}_command`]: 1 });
  s.dead.add(group.members[0]); s.dead.add(group.members[1]);
  s.vars.hold_b = group.recaptureHoldSeconds;
  const paused = s.tick().filter(x => x.id === u);
  assert.deepEqual(paused.map(x => x.kind), ['stand']);
  assert.equal(s.vars[`${group.id}_state`], 2);
  assert.equal(s.vars[`${group.id}_recapture_used`], 0);
  assert.equal(s.vars[`${u}_leg`], 1);
  for (let n = 0; n < group.regroupSeconds - 1; n++) assert.equal(s.tick().filter(x => x.id === u).length, 0);
  // Clear the public pressure first to verify ordinary resume is the SAME leg.
  s.vars.hold_b = 0;
  assert.deepEqual(s.tick().filter(x => x.id === u).map(x => [x.kind, x.target]), [['navmesh', `${u}_checkpoint_1`]]);
  assert.equal(s.vars[`${u}_leg`], 1);
  s.vars.hold_b = group.recaptureHoldSeconds;
  const retake = s.tick().filter(x => x.id === u);
  assert.deepEqual(retake.map(x => [x.kind, x.target]), [['navmesh', `${u}_checkpoint_2`]]);
  assert.equal(s.vars[`${group.id}_recapture_used`], 1);
  assert.equal(s.vars[`${u}_leg`], final);
  assert.equal(s.tick().filter(x => x.id === u).length, 0);
  assert.equal(s.vars[`${group.id}_regroup_used`], 1);
});

test('retake may release waiting support from public B state, never from enemy coordinates', () => {
  const s = simulation('standard'), group = s.manifest.tactics.groups.find(g => g.team === 1 && g.role === 'support'), u = group.members[0];
  s.vars.hold_b = group.recaptureHoldSeconds;
  const commands = s.tick().filter(x => x.id === u);
  assert.equal(s.vars[`${group.id}_state`], 1);
  assert.equal(s.vars[`${group.id}_recapture_used`], 1);
  assert.deepEqual(commands.map(x => [x.kind, x.target]), [['navmesh', `${u}_checkpoint_2`]]);
  assert(s.vars.ai_clock < group.releaseSeconds);
});

test('pressure releases groups sooner and regroup resume restores speed with at most one active intent', () => {
  const standard = simulation('standard'), pressure = simulation('pressure');
  for (let n = 0; n < 4; n++) { standard.tick(); pressure.tick(); }
  assert.equal(standard.vars.team1_mobile_state, 0);
  assert.equal(pressure.vars.team1_mobile_state, 1);
  const g = pressure.manifest.tactics.groups.find(x => x.team === 1 && x.role === 'support'), u = g.members[2];
  pressure.vars[`${g.id}_state`] = 1;
  pressure.vars[`${u}_phase`] = 1; pressure.vars[`${u}_leg`] = 1; pressure.vars[`${u}_command`] = 1;
  pressure.dead.add(g.members[0]); pressure.dead.add(g.members[1]);
  pressure.tick();
  for (let n = 0; n < g.regroupSeconds; n++) {
    const result = pressure.tick();
    for (const id of new Set(result.map(x => x.id))) {
      const intents = result.filter(x => x.id === id && x.kind !== 'stand');
      assert(intents.length <= 1, `Multiple active intents for ${id}`);
    }
  }
  const resumed = pressure.commands.find(x => x.id === u);
  assert.equal(resumed.kind, 'navmesh'); assert(resumed.speed > 0);
});

test('B retention uses per-unit actual objective presence and three consecutive exits, not a short excursion', () => {
  const s = simulation('standard'), u = 'tank_1_1';
  s.vars.team1_vanguard_state = 1;
  s.vars[`${u}_phase`] = 3; s.vars[`${u}_leg`] = 1; s.vars[`${u}_command`] = 1;
  s.tick(); assert.equal(s.vars[`${u}_outside_b_elapsed`], 1);
  s.locations.set(u, new Set(['objective_b']));
  s.tick(); assert.equal(s.vars[`${u}_outside_b_elapsed`], 0);
  assert.equal(s.vars[`${u}_phase`], 3);
  s.locations.delete(u);
  for (let n = 0; n < 2; n++) {
    assert.equal(s.tick().filter(x => x.id === u).length, 0);
    assert.equal(s.vars[`${u}_phase`], 3);
  }
  assert.deepEqual(s.tick().filter(x => x.id === u).map(x => [x.kind, x.target]), [['navmesh', `${u}_checkpoint_1`]]);
  assert.equal(s.vars[`${u}_phase`], 1);
  assert.equal(s.tick().filter(x => x.id === u).length, 0);
});

test('dead B units and regrouping groups never receive return or attack commands', () => {
  const s = simulation('standard'), u = 'tank_1_1';
  s.vars.team1_vanguard_state = 1;
  s.vars[`${u}_phase`] = 3; s.vars[`${u}_leg`] = 1; s.vars[`${u}_command`] = 1;
  s.dead.add(u);
  for (let n = 0; n < 4; n++) assert.equal(s.tick().filter(x => x.id === u).length, 0);
  const g = s.manifest.tactics.groups.find(x => x.team === 1 && x.role === 'mobile'), other = g.members[2];
  s.vars[`${g.id}_state`] = 2;
  s.vars[`${g.id}_regroup_used`] = 1;
  s.vars[`${other}_phase`] = 3; s.vars[`${other}_command`] = 0;
  for (let n = 0; n < 4; n++) assert.equal(s.tick().filter(x => x.id === other).length, 0);
});
