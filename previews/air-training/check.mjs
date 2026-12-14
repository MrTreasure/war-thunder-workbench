import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parse, child, value, values } from '../cas-training/blk.mjs';
import { validateScene } from './generate.mjs';

const output = resolve(process.argv[2] ?? 'artifacts/private-cas-ai-research/air-build/output');
const scene = JSON.parse(await readFile('data/air-training-scene.json'));
validateScene(scene);
const files = (await readdir(output)).filter(name => name.endsWith('.blk'));
assert.equal(files.length, 3);
const actions = new Set(['varSetInt', 'varModify', 'getUnitsCount', 'triggerActivate', 'unitSetProperties', 'unitAttackTarget', 'playHint', 'missionFailed', 'missionMarkAsRespawnPoint']);
const conditions = new Set(['varCompareInt', 'unitWhenCountMatches']);
const checks = [];
for (const file of files) {
  const raw = await readFile(resolve(output, file)), manifest = JSON.parse(await readFile(resolve(output, `${file}.manifest.json`)));
  assert.deepEqual(raw, await readFile(resolve(output, `${file}.txt`)));
  assert.equal(raw.length, manifest.bytes); assert.equal(createHash('sha256').update(raw).digest('hex'), manifest.sha256);
  const root = { children: parse(raw.toString('utf8')) }, units = child(root, 'units').children, vars = new Set(child(root, 'variables').children.map(x => x.name));
  const unitNames = new Set(units.map(x => value(x, 'name'))), areas = new Set(child(root, 'areas').children.map(x => x.name));
  const triggers = child(root, 'triggers').children.filter(x => x.children), triggerNames = new Set(triggers.map(x => x.name));
  assert.equal(unitNames.size, units.length); assert.equal(triggerNames.size, triggers.length);
  assert.equal(value(child(child(root, 'mission_settings'), 'mission'), 'level'), 'levels/air_vietnam.bin');
  assert.equal(value(child(child(root, 'mission_settings'), 'mission'), 'isLimitedAmmo'), true);
  assert.equal(value(child(child(root, 'mission_settings'), 'mission'), 'isLimitedFuel'), true);
  assert.equal(units.filter(x => x.name === 'tankModels').length, 0);
  const ai = units.filter(x => x.name === 'armada' && value(child(x, 'props'), 'army') === 2);
  assert.equal(ai.length, manifest.policy.enemyCount); assert.equal(manifest.aiUnits.length, ai.length);
  for (const unit of ai) {
    assert.equal(value(unit, 'unit_class'), scene.enemyAircraft.unitClass); assert.equal(value(unit, 'weapons'), scene.enemyAircraft.weapons);
    assert.equal(value(child(unit, 'props'), 'isDelayed'), false);
    assert.equal(value(child(unit, 'props'), 'attack_type'), 'hold_fire');
    assert(!unit.children.some(x => /^bulletsCount/.test(x.name)), 'Use finite native preset, not invented missile counts');
    const record = manifest.aiUnits.find(x => x.id === value(unit, 'name'));
    const pos = value(unit, 'tm')[3]; assert(pos.every((n, j) => Math.abs(n - record.spawn.position[j]) < 0.001));
  }
  const wings = values(child(child(root, 'mission_settings'), 'player'), 'wing');
  assert.equal(wings.length, 32); assert(wings.every(x => unitNames.has(x)));
  assert.deepEqual(values(child(units.find(x => value(x, 'name') === 'players_a'), 'props'), 'squad_members'), wings);
  const checkRefs = (node, key, set) => { for (const ref of values(node, key)) assert(set.has(ref), `Missing ${node.name}.${key}: ${ref}`); };
  for (const tr of triggers) {
    const events = child(tr, 'events').children;
    if (!['initialize', 'air_tick'].includes(tr.name)) assert.equal(events.length, 0, 'Only dispatcher may periodically issue enemy commands');
    for (const c of child(tr, 'conditions').children) {
      assert(conditions.has(c.name));
      if (c.name === 'varCompareInt') checkRefs(c, 'var_value', vars);
      else { checkRefs(c, 'object', unitNames); assert.equal(value(c, 'object_type'), 'isInAir'); assert.equal(value(c, 'unit_type_ex'), 'isPlayer'); }
    }
    for (const branch of ['actions', 'else_actions']) for (const a of child(tr, branch).children) {
      assert(actions.has(a.name), `Unproven action: ${a.name}`);
      if (['varSetInt', 'varModify', 'getUnitsCount'].includes(a.name)) checkRefs(a, 'var', vars);
      if (a.name === 'getUnitsCount') { checkRefs(a, 'target', unitNames); assert.equal(value(a, 'target_type'), 'isKilled'); }
      if (a.name === 'triggerActivate') checkRefs(a, 'target', triggerNames);
      if (a.name === 'unitSetProperties') { checkRefs(a, 'object', unitNames); if (value(a, 'speed') !== undefined) assert.equal(tr.name, 'initialize', 'Initial speed only, no repeated forced speed'); }
      if (a.name === 'unitAttackTarget') {
        assert(tr.name.endsWith('_engagement_permission')); checkRefs(a, 'object', unitNames); assert.deepEqual(values(a, 'target'), ['players_a']);
        const guards = child(tr, 'conditions').children; assert(guards.some(c => value(c, 'var_value') === 'airborne_player_present' && value(c, 'value') === 1));
        assert(guards.some(c => /_phase$/.test(value(c, 'var_value') ?? '') && value(c, 'value') === 0));
      }
      if (a.name === 'missionMarkAsRespawnPoint') checkRefs(a, 'target', areas);
    }
  }
  assert.equal(triggers.filter(x => child(x, 'events').children.some(e => e.name === 'periodicEvent')).length, 1);
  assert.equal(child(root, 'imports').children.length, 0);
  for (const forbidden of ['unitRestore', 'unitRespawn', 'unitWakeUp', 'unitPutToSleep', 'thrust_mult', 'isImmortal', 'lockSpeed', 'wait{']) assert(!raw.toString().includes(forbidden));
  assert.equal(manifest.completionRules.noMissileEvasionScore, true);
  checks.push({ file, aiAircraft: ai.length, finiteMissilesPerAircraft: 12, playerWings: wings.length, triggers: triggers.length, status: 'syntax / references / state guards / finite preset / geometry provenance checked' });
}
console.log(JSON.stringify({ status: 'static-checks-passed', gameRuntime: 'not tested; native flight, real player binding, missile launch/guidance, RWR and terrain clearance require client acceptance', checks }, null, 2));
