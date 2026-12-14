import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileAiRespawns } from './ai-respawns.mjs';
import { createMission } from './mission.mjs';
import { parse, write, child, value, values } from './blk.mjs';

const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
const units = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
const defaultPolicy = JSON.parse(await readFile(new URL('../../data/cas-ai-respawns.json', import.meta.url)));
const mission = createMission(scene, units, 'standard');
const ground = mission.manifest.groundUnits, defenses = mission.manifest.defenseUnits;

// Interprets emitted BLK state actions with externally supplied death/alive facts.
// In particular unitRespawn NEVER implies an immediate live birth here. This does
// not model the game scheduler, physical respawn, ammo, combat, or pathfinding.
function simulation(options = defaultPolicy) {
  const plan = compileAiRespawns(ground, defenses, options);
  const nodes = parse(write([...plan.areas, ...plan.variables, ...plan.triggers]));
  const triggers = new Map(nodes.filter(n => child(n, 'actions')).map(n => [n.name, n]));
  const vars = Object.fromEntries(plan.variables.map(n => [n.name, n.value]));
  for (const name of Object.values(plan.metadata.externalResetVariables).flat()) vars[name] = 0;
  vars.team1_vanguard_state = 2; // unrelated group state must survive unit recovery
  const facts = new Map([...ground, ...defenses].map(u => [u.id, { dead: false, alive: true }]));
  const requests = [];
  let clock = 0;
  const assign = (name, n) => { assert(Object.hasOwn(vars, name), `Undefined write ${name}`); vars[name] = n; };
  const condition = node => {
    assert.equal(node.name, 'varCompareInt');
    const x = vars[value(node, 'var_value')], y = value(node, 'value');
    assert.notEqual(x, undefined);
    const op = value(node, 'comparasion_func');
    assert(['equal', 'less', 'more'].includes(op));
    return op === 'equal' ? x === y : op === 'less' ? x < y : x > y;
  };
  const run = name => {
    const tr = triggers.get(name); assert(tr, `Missing callback ${name}`);
    const branch = child(tr, 'conditions').children.every(condition) ? 'actions' : 'else_actions';
    for (const node of child(tr, branch).children) {
      const get = key => value(node, key);
      if (node.name === 'varSetInt') assign(get('var'), get('value'));
      else if (node.name === 'varModify') { assert.equal(get('operator'), 'add'); assign(get('var'), vars[get('var')] + get('value')); }
      else if (node.name === 'getUnitsCount') {
        const type = get('target_type'); assert(['isKilled', 'isAlive'].includes(type));
        assign(get('var'), values(node, 'target').filter(id => facts.get(id)[type === 'isKilled' ? 'dead' : 'alive']).length);
      } else if (node.name === 'triggerActivate') {
        assert.equal(get('activate_type'), 'checkConidtions');
        assert.equal(get('check_trigger_status'), false);
        assert.equal(get('after_activation'), 'disable'); run(get('target'));
      } else if (node.name === 'unitRespawn') requests.push({ id: get('object'), area: get('target'), clock, delay: get('delay') });
      else throw Error(`Unmodeled action ${node.name}`);
    }
  };
  const tick = (n = 1) => { for (let k = 0; k < n; k++) { clock++; run('ai_respawn_tick'); } };
  const kill = id => facts.set(id, { dead: true, alive: false });
  const birth = id => facts.set(id, { dead: false, alive: true });
  return { plan, nodes, triggers, vars, facts, requests, tick, kill, birth };
}

test('native rear areas and references preserve existing sixteen slots per team; no unit/healing actions', () => {
  const s = simulation(), slotIds = new Set([...ground, ...defenses].map(u => u.id));
  const areaNames = new Set(s.plan.areas.map(a => a.name)), variableNames = new Set(s.plan.variables.map(v => v.name));
  assert.equal(s.plan.areas.length, 32);
  assert.equal(variableNames.size, s.plan.variables.length);
  assert.deepEqual(s.plan.metadata.perTeamSlots, { 1: 16, 2: 16 });
  for (const record of [...ground, ...defenses]) {
    const area = s.plan.areas.find(a => a.name === `ai_respawn_${record.id}_rear`);
    assert.deepEqual(value(area, 'tm')[3], record.spawn.position);
    const yaw = Math.atan2(value(area, 'tm')[0][2], value(area, 'tm')[0][0]) * 180 / Math.PI;
    assert(Math.abs(yaw - record.spawn.headingDeg) < 1e-9);
  }
  const declared = new Set([...variableNames, ...Object.values(s.plan.metadata.externalResetVariables).flat()]);
  const walk = nodes => { for (const node of nodes) {
    assert(!['armada', 'tankModels', 'unitRestore', 'unitSetProperties', 'unitAttackTarget', 'unitMoveTo', 'wait'].includes(node.name));
    if (['varSetInt', 'varModify', 'getUnitsCount'].includes(node.name)) assert(declared.has(value(node, 'var')));
    if (node.name === 'varCompareInt') assert(declared.has(value(node, 'var_value')));
    if (node.name === 'triggerActivate') assert(s.triggers.has(value(node, 'target')));
    if (node.name === 'unitRespawn') { assert(slotIds.has(value(node, 'object'))); assert(areaNames.has(value(node, 'target'))); }
    if (node.children) walk(node.children);
  } };
  walk(s.nodes);
  for (const [name, tr] of s.triggers) {
    assert.equal(value(tr, 'is_enabled'), name === 'ai_respawn_tick');
    assert.equal(child(tr, 'events').children[0].name, 'periodicEvent');
  }
});

test('alive or merely inactive units never consume a life; fresh deaths wait full 45/90 seconds', () => {
  const s = simulation();
  s.tick(120); assert.equal(s.requests.length, 0);
  const tank = ground[0].id, defense = defenses[0].id;
  s.facts.set(tank, { dead: false, alive: false }); s.tick(100); assert.equal(s.requests.length, 0);
  s.kill(tank); s.kill(defense); s.tick(); // first observation, not one elapsed second
  s.tick(44); assert.equal(s.requests.length, 0);
  s.tick(); assert.deepEqual(s.requests.map(r => r.id), [tank]);
  s.tick(44); assert.deepEqual(s.requests.map(r => r.id), [tank]);
  s.tick(); assert.deepEqual(s.requests.map(r => r.id), [tank, defense]);
});

test('asynchronous pending birth is requested once; confirmation resets only that tank FSM', () => {
  const s = simulation(), id = ground[0].id;
  for (const name of s.plan.metadata.externalResetVariables[id]) s.vars[name] = 7;
  s.kill(id); s.tick(46);
  assert.equal(s.requests.length, 1);
  s.tick(200); assert.equal(s.requests.length, 1);
  assert.equal(s.vars[`ai_respawn_${id}_pending`], 1);
  assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 0);
  assert.equal(s.vars[`${id}_phase`], 7, 'Issuing a command is not live birth');
  s.birth(id); s.tick();
  assert.equal(s.vars[`ai_respawn_${id}_pending`], 0);
  assert.equal(s.vars[`ai_respawn_${id}_used`], 1);
  for (const name of s.plan.metadata.externalResetVariables[id]) assert.equal(s.vars[name], 0);
  assert.equal(s.vars.team1_vanguard_state, 2);
  assert.deepEqual(s.plan.metadata.externalResetVariables[defenses[0].id], []);
  s.tick(100); assert.equal(s.requests.length, 1);
});

test('two replacements per slot, last pending life is not exhausted; third death is exhausted', () => {
  const s = simulation(), id = ground[0].id;
  for (let life = 1; life <= 2; life++) {
    s.kill(id); s.tick(46); assert.equal(s.requests.length, life);
    assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 0);
    s.tick(50); assert.equal(s.requests.length, life);
    s.birth(id); s.tick();
  }
  s.kill(id); s.tick();
  assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 1);
  s.tick(200); assert.equal(s.requests.length, 2);
});

test('temporary all-dead teams wait, every SPAA budget is finite, only final deaths count sixteen', () => {
  const s = simulation(), side = [...ground, ...defenses].filter(u => u.team === 1);
  for (let life = 1; life <= 2; life++) {
    side.forEach(u => s.kill(u.id)); s.tick();
    assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 0);
    s.tick(90);
    assert.equal(s.requests.length, life * 16);
    assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 0, 'Last pending replacements are still remaining forces');
    side.forEach(u => s.birth(u.id)); s.tick();
  }
  side.forEach(u => s.kill(u.id)); s.tick(100);
  assert.equal(s.requests.length, 32);
  assert.equal(s.vars[s.plan.exhaustedVarsByTeam[1]], 16);
  assert.equal(s.vars[s.plan.exhaustedVarsByTeam[2]], 0);
});

test('cancelled death wait cannot shorten a later death; zero-budget policy and invalid inputs', () => {
  const s = simulation(), id = ground[0].id;
  s.kill(id); s.tick(35); s.birth(id); s.tick(); s.kill(id); s.tick(45);
  assert.equal(s.requests.length, 0); s.tick(); assert.equal(s.requests.length, 1);
  const none = simulation({ ...defaultPolicy, extraRespawnsPerSlot: 0 });
  none.kill(id); none.tick(100); assert.equal(none.requests.length, 0); assert.equal(none.vars[none.plan.exhaustedVarsByTeam[1]], 1);
  assert.throws(() => compileAiRespawns(ground.slice(1), defenses), /sixteen/);
  assert.throws(() => compileAiRespawns([...ground, ground[0]], defenses), /unique/);
  assert.throws(() => compileAiRespawns(ground, defenses, { ...defaultPolicy, extraRespawnsPerSlot: Infinity }), /policy/);
  assert.throws(() => compileAiRespawns(ground.map((u, n) => n ? u : { ...u, spawn: { ...u.spawn, position: [1, NaN, 2] } }), defenses), /proven/);
});
