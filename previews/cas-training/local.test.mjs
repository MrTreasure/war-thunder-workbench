import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLocalMission } from './local.mjs';
import { child, value, values, parse, write } from './blk.mjs';
import presets from '../../data/cas-local-player-presets.json' with { type: 'json' };

const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
const configs = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
const build = diagnostic => ({ children: parse(write(createLocalMission(scene, configs, 'standard', diagnostic).nodes)) });

test('local player has the verified CAS preset and one real player wing, without room spawns or dummy ownership gates', () => {
  const root = build(false), units = child(root, 'units').children, settings = child(root, 'mission_settings');
  assert.equal(value(child(settings, 'mission'), 'type'), 'singleMission');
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
    assert(!child(trigger, 'actions').children.some(action => action.name === 'missionMarkAsRespawnPoint'));
  }
});

test('local version retains sixteen real ground vehicles per side and correct single-player win and loss actions', () => {
  const root = build(false), ground = child(root, 'units').children.filter(unit => unit.name === 'tankModels');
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
