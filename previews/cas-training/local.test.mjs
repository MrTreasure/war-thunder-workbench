import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLocalMission } from './local.mjs';
import { child, value, values, parse, write } from './blk.mjs';
import presets from '../../data/cas-local-player-presets.json' with { type: 'json' };
import airfields from '../../data/cas-airfields.json' with { type: 'json' };

const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
const configs = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
const build = diagnostic => ({ children: parse(write(createLocalMission(scene, configs, 'standard', diagnostic).nodes)) });

test('local player has the verified CAS preset and one real player wing, without room spawns or dummy ownership gates', () => {
  const root = build(false), units = child(root, 'units').children, settings = child(root, 'mission_settings');
  assert.equal(value(child(settings, 'mission'), 'type'), 'singleMission');
  assert.equal(value(child(settings, 'mission'), 'restoreType'), 'manual');
  const player = units.find(unit => value(unit, 'name') === value(child(settings, 'player'), 'wing'));
  assert.equal(value(player, 'unit_class'), 'su_30mkk');
  assert.equal(value(player, 'weapons'), 'su_30mkk_kh_29t_r73');
  assert.deepEqual(new Set(values(player, 'modification')), new Set(presets.aircraft.su_30mkk.modifications));
  assert.equal(presets.aircraft.su_30mkk.missiles.su_kh_29td, 6);
  assert.equal(presets.aircraft.su_30mkk.source.sha256, 'b962d5aed695a6eef6ffabe73acd931323f9347294d1e71474af640b6e9998bd');
  assert.equal(child(settings, 'player_teamB'), undefined);
  assert(!units.some(unit => value(unit, 'unit_class') === 'dummy_plane'));
  assert.deepEqual(values(child(units.find(unit => value(unit, 'name') === 'players'), 'props'), 'squad_members'), ['player_1']);
  for (const trigger of child(root, 'triggers').children.filter(item => item.children)) {
    for (const action of child(trigger, 'actions').children.filter(action => action.name === 'missionMarkAsRespawnPoint')) {
      assert.equal(value(action, 'isAirfield'), true);
      assert.equal(value(action, 'target'), 't1_airfield');
      assert.equal(value(action, 'forceCreate'), false);
    }
  }
});

test('first spawn and finite retries explicitly use the same native air area, without a shared overspeed setting', () => {
  const root = build(false), triggers = child(root, 'triggers');
  const initial = child(child(triggers, 'initialize'), 'actions').children.find(action => action.name === 'unitRespawn');
  const retry = child(child(triggers, 'local_player_respawn_check'), 'actions').children.find(action => action.name === 'unitRespawn');
  assert.equal(value(initial, 'delay'), 0.01);
  assert.equal(value(retry, 'delay'), 5);
  assert.equal(value(initial, 'target'), 'air_spawn_1');
  assert.equal(value(retry, 'target'), value(initial, 'target'));
  const area = child(child(root, 'areas'), value(initial, 'target'));
  assert.deepEqual(value(area, 'tm')[3], scene.airSpawns.find(point => point.team === 1).position);
  for (const trigger of triggers.children.filter(item => item.children)) {
    for (const action of child(trigger, 'actions').children) {
      if (value(action, 'object') === 'player_1') assert.equal(value(action, 'speed'), undefined);
    }
  }
});

test('local version retains sixteen real ground vehicles per side and correct single-player win and loss actions', () => {
  const root = build(false), ground = child(root, 'units').children.filter(unit => unit.name === 'tankModels');
  const setup = child(child(child(root, 'triggers'), 'initialize'), 'actions').children.filter(action => action.name === 'unitSetProperties' && value(action, 'accuracy') !== undefined);
  for (const properties of setup) {
    assert.equal(value(properties, 'advancedCollisionAvoidance'), true);
    assert.equal(value(properties, 'advencedCollisionAvoidance'), undefined);
  }
  for (const team of [1, 2]) assert.equal(ground.filter(unit => value(child(unit, 'props'), 'army') === team).length, 16);
  for (const name of ['victory_a', 'eliminated_b']) {
    assert(child(child(child(root, 'triggers'), name), 'actions').children.some(action => action.name === 'missionCompleted'));
  }
  for (const name of ['victory_b', 'eliminated_a']) {
    const action = child(child(child(root, 'triggers'), name), 'actions').children.find(action => action.name === 'missionFailed');
    assert(action);
    assert.equal(value(action, 'team'), undefined);
  }
  assert(value(child(child(root, 'mission_settings'), 'mission'), 'locDesc').includes('120秒'));
});

test('friendly native airport is an active airfield object, preserves its terrain transform and does not add ground combat units', () => {
  const root = build(false), units = child(root, 'units').children;
  const airport = units.find(unit => value(unit, 'name') === 't1_airfield');
  assert.equal(airport.name, 'objectGroups');
  assert.equal(value(airport, 'unit_class'), 'dynaf_pg_1line_3000_universal');
  assert.deepEqual(value(airport, 'tm'), airfields.friendly.tm);
  assert.equal(value(child(airport, 'props'), 'army'), 1);
  assert.equal(value(child(airport, 'props'), 'active'), true);
  assert.equal(value(child(root, 'objLayers').children[value(airport, 'objLayer')], 'enabled'), true);
  assert.equal(units.filter(unit => unit.name === 'tankModels').length, 32);
  assert.equal(Math.hypot(...airfields.runway.start.map((n, i) => n - airfields.runway.end[i])), 3200);
  assert.equal(airfields.runway.width, 120);
  const mark = child(child(child(root, 'triggers'), 'initialize'), 'actions').children.find(action => value(action, 'target') === 'friendly_airfield_return');
  assert.equal(mark.name, 'missionMarkAsWaypoint');
  assert(child(child(root, 'areas'), 'friendly_airfield_return'));
  const register = child(child(child(root, 'triggers'), 'initialize'), 'actions').children.find(action => action.name === 'missionMarkAsRespawnPoint');
  assert.equal(value(register, 'isAirfield'), true);
  assert.equal(value(register, 'target'), 't1_airfield');
  assert.equal(value(register, 'team'), 'A');
});

test('movement diagnostic sends direct area commands to all thirty main tanks without running the unverified tactical dispatcher', () => {
  const root = build(true), triggers = child(root, 'triggers');
  assert.equal(value(child(triggers, 'tactical_tick'), 'is_enabled'), false);
  const direct = child(triggers, 'local_direct_movement_check');
  assert.equal(value(direct, 'is_enabled'), true);
  const actions = child(direct, 'actions').children, moves = actions.filter(action => action.name === 'unitMoveTo');
  assert.equal(new Set(moves.map(action => value(action, 'object'))).size, 30);
  for (const move of moves) {
    assert.equal(value(move, 'target'), 'objective_b');
    assert.equal(value(move, 'follow_target'), false);
    const restore = actions[actions.indexOf(move) - 1];
    assert.equal(restore.name, 'unitSetProperties');
    assert.equal(value(restore, 'object'), value(move, 'object'));
    assert.equal(value(restore, 'move_type'), 'navmesh');
    assert(value(restore, 'speed') > 0);
  }
  assert.notEqual(value(child(child(root, 'mission_settings'), 'mission'), 'name'), value(child(child(build(false), 'mission_settings'), 'mission'), 'name'));
});

test('AI reinforcements preserve 16 slots and elimination waits for every finite life', () => {
  const root = build(false), triggers = child(root, 'triggers');
  for (const [team, letter] of [[1, 'a'], [2, 'b']]) {
    const conditions = child(child(triggers, `eliminated_${letter}`), 'conditions').children;
    assert.equal(conditions.length, 1);
    assert.equal(value(conditions[0], 'var_value'), `ai_respawn_team${team}_exhausted`);
    assert.equal(value(conditions[0], 'value'), 16);
  }
  assert.equal(value(child(triggers, 'ai_respawn_tick'), 'is_enabled'), true);
  const respawns = triggers.children.flatMap(trigger => child(trigger, 'actions')?.children || []).filter(action => action.name === 'unitRespawn' && value(action, 'object') !== 'player_1');
  assert.equal(respawns.length, 32);
  assert.equal(new Set(respawns.map(action => value(action, 'object'))).size, 32);
});


test('airport spawning uses the native runway action after the selected delay, never an objectGroups area target', () => {
  const result = createLocalMission(scene, configs, 'standard', false, presets.default, undefined, { respawnLocation: 'airfield' });
  const root = {children: parse(write(result.nodes))}, triggers = child(root, 'triggers');
  const initial = child(child(triggers, 'initialize'), 'actions').children;
  const retry = child(child(triggers, 'local_player_respawn_check'), 'actions').children;
  for (const [actions, delay] of [[initial, 0.01], [retry, 5]]) {
    const index = actions.findIndex(action => action.name === 'spawnOnAirfield');
    assert(index > 0);
    assert.equal(actions[index - 1].name, 'wait');
    assert.equal(value(actions[index - 1], 'time'), delay);
    assert.equal(value(actions[index], 'runwayName'), airfields.friendly.name);
    assert.equal(value(actions[index], 'objects'), 'player_1');
    assert(!actions.some(action => action.name === 'unitRespawn' && value(action, 'object') === 'player_1'));
  }
  assert.equal(value(retry[0], 'var'), 'local_player_pending');
  assert.equal(value(retry[0], 'value'), 1);
  assert.equal(result.manifest.respawnLocation, 'airfield');
  assert.equal(result.manifest.playerRespawnDelaySeconds, 5);
  assert.throws(() => createLocalMission(scene, configs, 'standard', false, presets.default, undefined, {respawnLocation: 'unknown'}), /Invalid player respawn location/);
});
