import test from 'node:test';
import assert from 'node:assert/strict';
import players from '../data/cas-local-player-presets.json' with { type: 'json' };
import scene from '../previews/cas-training/data/japan-scene.json' with { type: 'json' };
import configs from '../previews/cas-training/data/units.json' with { type: 'json' };
import { buildCasTraining, getTrainingLoadouts, getCasDeployment } from '../src/training-builder.ts';
import { createLocalMission } from '../previews/cas-training/local-core.mjs';
import { parse, child, value } from '../previews/cas-training/blk.mjs';

test('browser export rejects unowned planes, cross-aircraft presets and unknown difficulties', async () => {
  const owned = new Set(['su_30mkk']);
  await assert.rejects(buildCasTraining({ aircraftId: 'a_10a_early', loadoutId: getTrainingLoadouts('a_10a_early')[0].id, difficulty: 'standard' }, owned), /已拥有/);
  await assert.rejects(buildCasTraining({ aircraftId: 'su_30mkk', loadoutId: getTrainingLoadouts('a_10a_early')[0].id, difficulty: 'standard' }, owned), /挂载/);
  await assert.rejects(buildCasTraining({ aircraftId: 'su_30mkk', loadoutId: getTrainingLoadouts('su_30mkk')[0].id, difficulty: 'unknown' }, owned), /难度/);
  assert.deepEqual(getTrainingLoadouts('unverified_plane'), []);
});

test('each verified aircraft and loadout is exported as the confirmed plane and exact native preset', async () => {
  for (const id of Object.keys(players.aircraft)) {
    const loadouts = getTrainingLoadouts(id);
    assert.equal(loadouts.length, 2, id);
    for (const loadout of loadouts) {
      const artifact = await buildCasTraining({ aircraftId: id, loadoutId: loadout.id, difficulty: 'standard' }, new Set([id]));
      const root = { children: parse(await artifact.blob.text()) };
      const player = child(root, 'units').children.find(unit => value(unit, 'name') === 'player_1');
      assert.equal(value(player, 'unit_class'), id);
      assert.equal(value(player, 'weapons'), loadout.weaponPreset);
      assert.equal(value(child(child(root, 'mission_settings'), 'mission'), 'type'), 'singleMission');
      assert.equal(value(child(child(root, 'mission_settings'), 'mission'), 'restoreType'), 'manual');
      assert(artifact.filename.endsWith(`.${artifact.sha256.slice(0, 16)}.blk`));
    }
  }
});

test('deployment markers match actual generated unit identities, armies and native positions in every difficulty', () => {
  for (const difficulty of ['introduction', 'standard', 'pressure']) {
    const deployment = getCasDeployment(difficulty), actual = createLocalMission(scene, configs, difficulty);
    const units = [...actual.manifest.groundUnits, ...actual.manifest.defenseUnits];
    assert.equal(deployment.groundUnits.length, 32);
    assert.equal(units.length, deployment.groundUnits.length);
    for (const point of deployment.groundUnits) {
      const unit = units.find(unit => unit.id === point.id);
      assert(unit, point.id);
      assert.equal(point.team, unit.team);
      assert.equal(point.unitClass, unit.unitClass);
      assert.deepEqual(point.position, unit.spawn.position);
    }
    assert.deepEqual(deployment.airSpawn.position, scene.airSpawns.find(point => point.team === 1).position);
    assert(Math.hypot(deployment.airSpawn.position[0] - scene.objective.position[0], deployment.airSpawn.position[2] - scene.objective.position[2]) > 14000);
  }
});
