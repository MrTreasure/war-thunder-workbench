import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMission } from './generate.mjs';
import { parse, write, child, value, values } from '../cas-training/blk.mjs';

const scene = JSON.parse(await readFile(new URL('../../data/air-training-scene.json', import.meta.url)));
// Only interprets the generated BLK state contract; it is not an aircraft,
// player substitution, missile, radar or terrain simulator.
function simulation(difficulty) {
  const result = createMission(scene, difficulty), root = { children: parse(write(result.nodes)) };
  const vars = Object.fromEntries(child(root, 'variables').children.map(x => [x.name, x.value]));
  const units = child(root, 'units').children, groups = new Map(units.filter(x => x.name === 'squad').map(x => [value(x, 'name'), values(child(x, 'props'), 'squad_members')]));
  const triggers = new Map(child(root, 'triggers').children.filter(x => x.children).map(x => [x.name, x]));
  const dead = new Set(), airborneHumans = new Set(), attacks = [], endings = [];
  const expanded = names => names.flatMap(x => groups.get(x) ?? [x]);
  function condition(c) {
    if (c.name === 'varCompareInt') { const x = vars[value(c, 'var_value')], y = value(c, 'value'); return ({ equal: x === y, more: x > y, less: x < y })[value(c, 'comparasion_func')]; }
    if (c.name === 'unitWhenCountMatches') {
      assert.equal(value(c, 'object_type'), 'isInAir'); assert.equal(value(c, 'unit_type_ex'), 'isPlayer');
      return expanded(values(c, 'object')).filter(x => airborneHumans.has(x) && !dead.has(x)).length > value(c, 'value');
    }
    throw new Error(`Unknown simulated condition ${c.name}`);
  }
  function run(name) {
    const tr = triggers.get(name); assert(tr);
    for (const a of child(tr, child(tr, 'conditions').children.every(condition) ? 'actions' : 'else_actions').children) {
      const get = key => value(a, key);
      if (a.name === 'varSetInt') vars[get('var')] = get('value');
      else if (a.name === 'varModify') { assert.equal(get('operator'), 'add'); vars[get('var')] += get('value'); }
      else if (a.name === 'getUnitsCount') { assert.equal(get('target_type'), 'isKilled'); vars[get('var')] = expanded(values(a, 'target')).filter(x => dead.has(x)).length; }
      else if (a.name === 'triggerActivate') run(get('target'));
      else if (a.name === 'unitAttackTarget') attacks.push(get('object'));
      else if (a.name === 'missionFailed') endings.push(get('team'));
      else assert(['playHint', 'missionMarkAsRespawnPoint', 'unitSetProperties'].includes(a.name));
    }
  }
  run('initialize');
  return { vars, groups, dead, airborneHumans, attacks, endings, manifest: result.manifest, tick: () => run('air_tick') };
}

test('placeholder wings never start practice or authorize attacks without airborne human input', () => {
  const s = simulation('pressure');
  for (let n = 0; n < 100; n++) s.tick();
  assert.equal(s.vars.started, 0); assert.equal(s.vars.practice_seconds, 0); assert.equal(s.vars.outcome, 0);
  assert.deepEqual(s.attacks, []); assert.deepEqual(s.endings, []);
  assert.equal(s.manifest.aiUnits.length, 2); assert(s.manifest.aiUnits.every(x => x.activeFromStart));
});

test('single enemy permission changes once at selected time, never claims a missile fired', () => {
  const s = simulation('introduction'); s.airborneHumans.add('player_a_02');
  for (let n = 0; n < 24; n++) s.tick();
  assert.deepEqual(s.attacks, []);
  s.tick(); assert.deepEqual(s.attacks, ['enemy_1']);
  for (let n = 0; n < 20; n++) s.tick();
  assert.deepEqual(s.attacks, ['enemy_1']); assert.equal(s.vars.outcome, 0);
  assert.equal(s.manifest.completionRules.noMissileEvasionScore, true);
});

test('pressure has two initial enemies and staggered attack permissions, no hidden spawn', () => {
  const s = simulation('pressure'); s.airborneHumans.add('player_a_01');
  for (let n = 0; n < 5; n++) s.tick();
  assert.deepEqual(s.attacks, ['enemy_1']);
  for (let n = 5; n < 28; n++) s.tick();
  assert.deepEqual(s.attacks, ['enemy_1', 'enemy_2']);
  assert.equal(s.manifest.aiUnits[0].nativeMissileCount, 12);
  assert.equal(s.manifest.aiUnits[1].nativeMissileCount, 12);
});

test('destroyed enemy cannot be ordered to attack and enemy elimination ends with an airborne participant', () => {
  const s = simulation('standard'); s.airborneHumans.add('player_a_01'); s.dead.add('enemy_1'); s.tick();
  assert.equal(s.vars.outcome, 2); assert.deepEqual(s.endings, ['B']); assert.deepEqual(s.attacks, []);
});

test('airborne absence has a grace period, resets on return, and never awards survival to absent players', () => {
  const s = simulation('standard'); s.airborneHumans.add('player_a_01'); s.tick(); s.airborneHumans.clear();
  for (let n = 0; n < 4; n++) s.tick();
  assert.equal(s.vars.outcome, 0); assert.equal(s.vars.practice_seconds, 1);
  s.airborneHumans.add('player_a_01'); s.tick(); assert.equal(s.vars.player_absent_seconds, 0);
  s.airborneHumans.clear(); s.vars.practice_seconds = 180;
  for (let n = 0; n < 5; n++) s.tick();
  assert.equal(s.vars.outcome, 1); assert.deepEqual(s.endings, ['A']);
});

test('survival timeout is a bounded practice outcome, not inferred missile evasion, and is terminal', () => {
  const s = simulation('pressure'); s.airborneHumans.add('player_a_01');
  for (let n = 0; n < 210; n++) s.tick();
  assert.equal(s.vars.outcome, 3); assert.deepEqual(s.endings, ['B']); assert.deepEqual(s.attacks, ['enemy_1', 'enemy_2']);
  const seconds = s.vars.practice_seconds;
  for (let n = 0; n < 10; n++) s.tick();
  assert.equal(s.vars.practice_seconds, seconds); assert.deepEqual(s.endings, ['B']);
});
