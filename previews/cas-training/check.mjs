import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parse, child, value, values } from './blk.mjs';
import { restoreTransportNames } from './transport.mjs';

const rootPath = resolve(process.argv[2] ?? 'artifacts/private-cas-ai-research/cas-build/output');
const files = (await readdir(rootPath)).filter(name => name.endsWith('.blk'));
assert.equal(files.length, 3, 'Three difficulty files required');
const supportedActions = new Set(['unitRespawn', 'varSetInt', 'varSetString', 'varModify', 'unitSetProperties', 'unitMoveTo', 'unitAttackTarget', 'unitPutToSleep', 'unitWakeUp', 'wait', 'playHint', 'missionMarkAsRespawnPoint', 'missionMarkAsWaypoint', 'triggerActivate', 'triggerEnable', 'missionFailed', 'getUnitsCount']);
const supportedConditions = new Set(['unitWhenInArea', 'unitWhenStatus', 'unitWhenCountMatches', 'varCompareInt']);
const checks = [];
for (const file of files) {
  const raw = await readFile(resolve(rootPath, file));
  assert.deepEqual(raw, await readFile(resolve(rootPath, `${file}.txt`)), 'URL transport must have identical bytes');
  const manifest = JSON.parse(await readFile(resolve(rootPath, `${file}.manifest.json`)));
  assert.equal(raw.length, manifest.bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'), manifest.sha256);
  const encoded = parse(raw.toString('utf8')), nodes = manifest.transportAliases ? restoreTransportNames(encoded, manifest.transportAliases) : encoded, root = { children: nodes };
  const section = name => { const node = child(root, name); assert(node, `Missing ${name}`); return node; };
  const units = section('units').children, areas = section('areas').children, triggers = section('triggers').children.filter(x => x.children);
  const groundVehicles = units.filter(unit => unit.name === 'tankModels');
  assert.equal(groundVehicles.length, 32, 'Exactly 32 actual ground vehicles, no additional reserves');
  const groundByTeam = {};
  for (const team of [1, 2]) {
    const side = groundVehicles.filter(unit => value(child(unit, 'props'), 'army') === team);
    assert.equal(side.reduce((total, unit) => total + value(child(unit, 'props'), 'count'), 0), 16, 'Sixteen ground vehicles per side including air defense');
    assert.equal(new Set(side.map(unit => value(unit, 'tm')[3].join(','))).size, 16, 'Distinct authored spawn positions');
    groundByTeam[team] = side.map(unit => value(unit, 'name'));
  }
  const unitIds = units.map(x => value(x, 'name')), areaIds = areas.map(x => x.name), triggerIds = triggers.map(x => x.name), varIds = section('variables').children.map(x => x.name);
  for (const list of [unitIds, areaIds, triggerIds, varIds]) assert.equal(new Set(list).size, list.length, 'Duplicate ID');
  const unitSet = new Set(unitIds), areaSet = new Set(areaIds), varSet = new Set(varIds), triggerSet = new Set(triggerIds);
  const variableDefaults = new Map(section('variables').children.map(node => [node.name, node.value]));
  const requireRefs = (node, key, known) => { for (const ref of values(node, key)) { const resolved = typeof ref === 'string' && ref.startsWith('@') ? variableDefaults.get(ref.slice(1)) : ref; assert(known.has(resolved), `${node.name}.${key} unresolved: ${ref}`); } };
  assert.equal(value(child(section('mission_settings'), 'mission'), 'level'), 'levels/avg_japan.bin');
  assert.equal(value(child(section('mission_settings'), 'mission'), 'allowEmptyTeams'), true);
  for (const name of ['player', 'player_teamB']) requireRefs(child(section('mission_settings'), name), 'wing', unitSet);
  for (const unit of units) {
    const props = child(unit, 'props');
    if (unit.name === 'squad') requireRefs(props, 'squad_members', unitSet);
    const tm = value(unit, 'tm'); assert(tm && tm[3].every(Number.isFinite));
    if (unit.name === 'tankModels') assert(tm[3][1] > 250 && tm[3][1] < 450, 'Native Japan ground anchor range, no decoded groundY');
    assert(!unit.children.some(x => x.name === 'thrust_mult' || x.name === 'isImmortal'));
  }
  for (const trig of triggers) {
    for (const condition of child(trig, 'conditions').children) {
      assert(supportedConditions.has(condition.name), `Unsupported condition ${condition.name}`);
      if (condition.name === 'unitWhenInArea') { requireRefs(condition, 'object', unitSet); requireRefs(condition, 'target', areaSet); assert.equal(value(condition, 'object_type'), 'isAlive'); }
      if (condition.name === 'varCompareInt') { requireRefs(condition, 'var_value', varSet); assert(['equal', 'more', 'notMore', 'less', 'notEqual'].includes(value(condition, 'comparasion_func'))); }
      if (['unitWhenStatus', 'unitWhenCountMatches'].includes(condition.name)) requireRefs(condition, 'object', unitSet);
    }
    for (const branch of ['actions', 'else_actions']) for (const action of child(trig, branch).children) {
      assert(supportedActions.has(action.name), `Unsupported action ${action.name}`);
      assert.notEqual(action.name, 'wait', 'Tactical state transitions must not leave asynchronous waits');
      if (['unitRespawn', 'varSetInt', 'varModify', 'getUnitsCount'].includes(action.name)) requireRefs(action, 'var', varSet);
      if (action.name === 'triggerActivate') { requireRefs(action, 'target', triggerSet); assert.equal(value(action, 'after_activation'), 'disable'); }
      if (action.name === 'triggerEnable') requireRefs(action, 'target', triggerSet);
      if (action.name === 'varSetString') { requireRefs(action, 'var', varSet); requireRefs(action, 'value', areaSet); }
      if (['unitPutToSleep', 'unitWakeUp', 'getUnitsCount'].includes(action.name)) requireRefs(action, 'target', unitSet);
      if (action.name === 'unitSetProperties') {
        requireRefs(action, 'object', unitSet);
        if (value(action, 'move_type') === 'navmesh') { assert.equal(values(action, 'target').length, 0, 'Area destination belongs to unitMoveTo'); assert(value(action, 'speed') > 0, 'Resume must restore speed after stand'); }
        assert.notEqual(value(action, 'ignoreGunSpeedLimits'), true);
        assert.notEqual(value(action, 'isImmortal'), true);
      }
      if (action.name === 'unitMoveTo') { requireRefs(action, 'object', unitSet); requireRefs(action, 'target', areaSet); assert(value(action, 'speed') > 0); assert.equal(value(action, 'follow_target'), false); }
      if (action.name === 'unitAttackTarget') { requireRefs(action, 'object', unitSet); requireRefs(action, 'target', unitSet); assert.equal(value(action, 'playerAttracted'), false); }
      if (['missionMarkAsRespawnPoint', 'missionMarkAsWaypoint'].includes(action.name)) requireRefs(action, 'target', new Set([...areaSet, ...unitSet]));
      if (action.name === 'unitRespawn') { requireRefs(action, 'object', unitSet); requireRefs(action, 'target', new Set([...areaSet, ...unitSet])); }
    }
  }
  const tacticalTick = triggers.find(t => t.name === 'tactical_tick');
  assert(tacticalTick, 'A single tactical dispatcher is required');
  assert.equal(value(child(tacticalTick, 'events').children[0], 'time'), 1, 'Tactical dispatcher runs once per second');
  assert(!triggers.some(t => /^tank_\d+_\d+_attack$/.test(t.name)), 'Do not periodically overwrite moving units with attack tasks');
  for (const trig of triggers) {
    const commands = ['actions', 'else_actions'].flatMap(branch => child(trig, branch).children)
      .filter(action => action.name === 'unitMoveTo' || action.name === 'unitAttackTarget' || action.name === 'unitSetProperties' && value(action, 'move_type'));
    if (commands.length && trig.name !== 'initialize') {
      assert.equal(child(trig, 'events').children[0]?.name, 'periodicEvent', 'Keep the native disabled-trigger event shape');
      assert.equal(value(trig, 'is_enabled'), false, 'Tactical children must not run independently');
    }
  }
  assert.equal(manifest.tactics.groups.length, 6, 'Three groups on each side');
  for (const team of [1, 2]) {
    const members = manifest.tactics.groups.filter(group => group.team === team).flatMap(group => group.members);
    assert.deepEqual(new Set(members), new Set(manifest.groundUnits.filter(unit => unit.team === team).map(unit => unit.id)), 'Each main tank belongs to exactly one tactical group');
    assert.equal(members.length, new Set(members).size);
  }
  for (const route of manifest.tactics.routes) {
    const record = manifest.groundUnits.find(unit => unit.id === route.unit);
    assert.equal(route.anchors.at(-1), record.homeObjective ?? 'B');
    assert(route.checkpoints.every(point => point.provenance && point.position.every(Number.isFinite)), 'Tactical waypoints require finite native coordinates and provenance');
    for (const point of route.checkpoints) if (point.provenance.parentPosition) {
      const [x, y, z] = point.provenance.parentPosition;
      assert.equal(point.position[1], y, 'Subregion uses native volume-center Y, not invented terrain Y');
      assert(Math.hypot(point.position[0] - x, point.position[2] - z) + point.radius <= point.provenance.parentRadius, 'Authored subregion must fit the native objective cylinder');
    }
  }
  const tick = triggers.find(t => t.name === 'objective_tick');
  assert.deepEqual(child(tick, 'actions').children.map(x => value(x, 'target')), ['scan_a', 'scan_b', 'progress_a', 'progress_b']);
  const tankIds = new Set(manifest.groundUnits.map(x => x.id));
  for (const scan of ['scan_a', 'scan_b']) {
    const condition = child(triggers.find(t => t.name === scan), 'conditions').children[0];
    assert(values(condition, 'object').every(id => tankIds.has(id)), 'Only declared ground units may capture');
  }
  assert.equal(triggers.filter(t => t.name === 'release_finite_reserves').length, 0, 'No extra reserve deployment above 16');
  assert(manifest.groundUnits.every(unit => !unit.reserve));
  for (const [team, letter] of [[1, 'a'], [2, 'b']]) {
    const count = triggers.find(t => t.name === `count_losses_${letter}`);
    assert.deepEqual(new Set(values(child(count, 'actions').children[0], 'target')), new Set(groundByTeam[team]), 'Loss condition must count the complete sixteen including defense');
    const eliminated = triggers.find(t => t.name === `eliminated_${letter}`);
    assert.equal(value(child(eliminated, 'conditions').children[0], 'value'), 16);
    assert.equal(manifest.defenseUnits.filter(unit => unit.team === team).length, manifest.preset.defenses);
  }
  assert.equal(nodes.some(x => x.name === 'imports' && x.children.length), false, 'Mission must be self-contained');
  assert(!raw.toString().includes('thrust_mult'));
  checks.push({ file, groundTanks: tankIds.size, groundVehicles: groundVehicles.length, teamSizes: [16, 16], tacticalGroups: 6, areas: areaIds.length, triggers: triggerIds.length, bytes: raw.length, status: 'syntax, references, capture actors, sixteen-per-team including defense, loss conditions, native anchors, synchronous tactical dispatcher, unique group membership, identical URL transport checked' });
}
console.log(JSON.stringify({ status: 'static-checks-passed', gameRuntime: 'not tested', checks }, null, 2));
