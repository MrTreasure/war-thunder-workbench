import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import policies from '../../data/air-ai-policies.json' with { type: 'json' };
import { block as b, text as t, int as i, real as r, bool as yes, matrix, write } from '../cas-training/blk.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const action = (name, children = []) => b(name, children);
const set = (name, n) => action('varSetInt', [t('var', name), i('value', n)]);
const increment = name => action('varModify', [t('var', name), t('operator', 'add'), r('value', 1)]);
const compare = (name, n, op = 'equal') => action('varCompareInt', [t('var_value', name), i('value', n), t('comparasion_func', op)]);
const activate = name => action('triggerActivate', [t('target', name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'doNotChange')]);
const hint = name => action('playHint', [t('hintType', 'standard'), t('name', name), t('action', 'show'), r('time', 9), i('priority', 1), t('team', 'A')]);
const finish = team => action('missionFailed', [t('team', team), i('debriefingTimer', 5), yes('timer', true)]);
const trigger = (name, conditions, actions, elseActions = [], options = {}) => b(name, [yes('is_enabled', options.init || options.tick || false),
  t('comments', options.tick ? 'Single synchronous airborne practice dispatcher.' : 'Manual state transition; no asynchronous wait.'),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', !!options.tick)]),
  b('events', options.init ? [b('initMission')] : options.tick ? [b('periodicEvent', [r('time', 1)])] : []),
  b('conditions', conditions), b('actions', actions), b('else_actions', elseActions)]);
const area = (id, spawn) => b(id, [t('type', 'Sphere'), matrix(spawn.position, spawn.headingDeg, [35, 35, 35]), i('objLayer', 0), b('props')]);
const squad = (id, members) => b('squad', [t('name', id), matrix([0, 0, 0]), b('props', members.map(x => t('squad_members', x)))]);

export function validateScene(scene) {
  if (scene.schemaVersion !== 1 || scene.mapId !== 'vietnam' || scene.level !== 'levels/air_vietnam.bin') throw new Error('Unsupported air scene');
  const p = scene.playerSpawn, q = scene.nativeOpposingAnchor;
  for (const anchor of [p, q]) {
    if (!anchor.provenance?.sha256 || !anchor.provenance.area || !anchor.position?.every(Number.isFinite)) throw new Error('Unproven native air anchor');
  }
  const dx = q.position[0] - p.position[0], dz = q.position[2] - p.position[2], length = Math.hypot(dx, dz), axis = [dx / length, dz / length];
  for (const spawn of scene.enemySpawns) {
    const d = spawn.design;
    if (!d || d.from !== p.id || d.towards !== q.id || !spawn.provenance?.sha256) throw new Error('Enemy geometry requires explicit design provenance');
    const expected = [p.position[0] + axis[0] * d.alongMeters - axis[1] * d.lateralMeters, d.worldY, p.position[2] + axis[1] * d.alongMeters + axis[0] * d.lateralMeters];
    if (expected.some((x, n) => Math.abs(x - spawn.position[n]) > 0.001)) throw new Error('Designed spawn does not match recorded derivation');
  }
  const aircraft = scene.enemyAircraft;
  if (aircraft.unitClass !== 'su_30sm2' || aircraft.weapons !== 'su_30sm2_r77' || aircraft.nativeMissileCount !== 12) throw new Error('Unknown enemy aircraft/preset');
  const count = aircraft.nativePresetChain.reduce((sum, slot) => sum + slot.weapons.reduce((n, w) => n + w.bullets, 0), 0);
  if (count !== 12) throw new Error('Finite native missile evidence mismatch');
}

export function createMission(scene, difficulty) {
  validateScene(scene);
  const policy = policies.profiles[difficulty];
  if (!policy || policies.schemaVersion !== 1 || policies.clockSeconds !== 1) throw new Error('Unsupported air policy');
  if (policy.enemyCount !== policy.releaseSeconds.length || policy.enemyCount > scene.enemySpawns.length) throw new Error('Enemy count/release schedule mismatch');
  const wings = Array.from({ length: scene.playerBinding.slots }, (_, n) => `player_a_${String(n + 1).padStart(2, '0')}`);
  const enemyIds = Array.from({ length: policy.enemyCount }, (_, n) => `enemy_${n + 1}`), aircraft = scene.enemyAircraft;
  const units = wings.map(name => b('armada', [t('name', name), matrix(scene.playerSpawn.position, scene.playerSpawn.headingDeg), t('unit_class', 'dummy_plane'), i('objLayer', 1), yes('closed_waypoints', false),
    b('props', [i('army', 1), i('count', 1), b('plane', [t('ai_skill', 'NORMAL'), t('task', 'FLY_WAYPOINT')])]), b('way')]));
  const aiUnits = enemyIds.map((id, index) => ({ id, unitClass: aircraft.unitClass, weapons: aircraft.weapons, nativeMissileCount: aircraft.nativeMissileCount, releaseSeconds: policy.releaseSeconds[index],
    initialSpeedKmh: policies.enemyInitialSpeedKmh, aiSkill: policies.aiSkill, spawn: scene.enemySpawns[index], activeFromStart: true, initialPhase: 'flight / hold fire', attackTiming: 'permission only; native lock and launch pending game validation' }));
  for (const record of aiUnits) units.push(b('armada', [t('name', record.id), matrix(record.spawn.position, record.spawn.headingDeg), t('unit_class', record.unitClass),
    t('weapons', record.weapons), ...aircraft.modificationIds.map(id => t('modification', id)), i('objLayer', 1), yes('closed_waypoints', false), yes('applyAllMods', false),
    b('props', [i('army', 2), i('count', 1), yes('isDelayed', false), t('attack_type', 'hold_fire'), yes('targetAir', true), yes('targetGnd', false), yes('use_search_radar', true), i('skill', aircraft.legacySkill),
      b('plane', [t('ai_skill', policies.aiSkill), t('task', 'FLY_WAYPOINT')])]), b('way')]));
  units.push(squad('players_a', wings), squad('enemies', enemyIds));
  const vars = ['started', 'airborne_player_present', 'practice_seconds', 'player_absent_seconds', 'enemy_losses', 'outcome'].map(id => i(id, 0));
  const triggers = [], tick = [];
  const add = (name, conditions, actions, elseActions = []) => { triggers.push(trigger(name, conditions, actions, elseActions)); return activate(name); };
  tick.push(add('scan_airborne_players', [action('unitWhenCountMatches', [t('object_type', 'isInAir'), t('object', 'players_a'), t('unit_type_ex', 'isPlayer'), t('func', 'more'), i('value', 0)])],
    [set('airborne_player_present', 1)], [set('airborne_player_present', 0)]));
  tick.push(action('getUnitsCount', [...enemyIds.map(id => t('target', id)), t('target_type', 'isKilled'), t('var', 'enemy_losses')]));
  for (const id of enemyIds) { vars.push(i(`${id}_phase`, 0), i(`${id}_dead`, 0)); tick.push(action('getUnitsCount', [t('target', id), t('target_type', 'isKilled'), t('var', `${id}_dead`)])); }
  tick.push(add('start_practice', [compare('started', 0), compare('airborne_player_present', 1), compare('outcome', 0)], [set('started', 1),
    hint('Air practice started. Enemy aircraft carry finite R-77-1 presets; actual launch and guidance must be checked in game.') ]));
  tick.push(add('advance_practice_clock', [compare('started', 1), compare('airborne_player_present', 1), compare('outcome', 0)], [increment('practice_seconds')]));
  tick.push(add('advance_absence_clock', [compare('started', 1), compare('airborne_player_present', 0), compare('outcome', 0)], [increment('player_absent_seconds')], [set('player_absent_seconds', 0)]));
  tick.push(add('airborne_participation_ended', [compare('started', 1), compare('player_absent_seconds', policies.playerAbsentGraceSeconds - 1, 'more'), compare('outcome', 0)],
    [set('outcome', 1), hint('No airborne player remains. Practice ended; this condition may mean leaving, landing, or aircraft loss, not a verified death event.'), finish('A')]));
  tick.push(add('all_enemies_eliminated', [compare('started', 1), compare('airborne_player_present', 1), compare('enemy_losses', policy.enemyCount), compare('outcome', 0)],
    [set('outcome', 2), hint('All configured enemy aircraft were eliminated. Practice completed.'), finish('B')]));
  tick.push(add('survival_practice_completed', [compare('started', 1), compare('airborne_player_present', 1), compare('practice_seconds', policy.survivalSeconds - 1, 'more'), compare('outcome', 0)],
    [set('outcome', 3), hint('Survival practice completed. This is not a count of missiles evaded and does not prove the AI fired a missile.'), finish('B')]));
  for (const record of aiUnits) tick.push(add(`${record.id}_engagement_permission`, [compare('started', 1), compare('airborne_player_present', 1), compare('outcome', 0),
    compare('practice_seconds', record.releaseSeconds - 1, 'more'), compare(`${record.id}_phase`, 0), compare(`${record.id}_dead`, 0)], [set(`${record.id}_phase`, 1),
    action('unitSetProperties', [t('object', record.id), t('attack_type', 'fire_at_will'), yes('targetAir', true), yes('targetGnd', false),
      b('controls', [t('ai_skill', policies.aiSkill), t('task', 'ATTACK_AIR'), t('target', 'players_a')]), b('plane', [t('ai_skill', policies.aiSkill), t('task', 'ATTACK_AIR'), t('target', 'players_a')])]),
    action('unitAttackTarget', [yes('playerAttracted', false), t('object', record.id), t('target', 'players_a'), t('weaponType', 'all')]) ]));
  const spawn = action('missionMarkAsRespawnPoint', [t('loc_name', 'Air practice / choose Team A'), t('target', 'air_spawn_a'), t('team', 'A'), yes('spawnEffect', false), r('radius', -1),
    yes('isStrictSpawn', false), yes('isAirfield', false), yes('isUnit', false), yes('forceCreate', false), yes('useExisting', false), yes('isIndividual', false), yes('showOnMap', true),
    b('tags', [yes('air', true), yes('type_bomber', false)])]);
  triggers.unshift(trigger('initialize', [], [spawn, ...aiUnits.map(x => action('unitSetProperties', [t('object', x.id), r('speed', policies.enemyInitialSpeedKmh)])),
    hint('Choose Team A and a hangar aircraft. All enemy aircraft exist from session start. Restart the room to reset. No extra AI or weapon respawns.')], [], { init: true }));
  triggers.push(trigger('air_tick', [], tick, [], { tick: true }));
  const mission = b('mission', [t('name', `air_${scene.mapId}_${difficulty}`), t('type', 'event'), t('level', scene.level), t('locName', `Air Vietnam / ${policy.label} / candidate`), t('environment', 'Day'), t('weather', 'clear'),
    yes('isLimitedFuel', true), yes('isLimitedAmmo', true), yes('isBotsAllowed', false), yes('allowEmptyTeams', true), i('timeLimit', 15), r('deathPenaltyMul', 0),
    b('allowedUnitTypes', [yes('isAirplanesAllowed', true), yes('isTanksAllowed', false), yes('isShipsAllowed', false), yes('isHelicoptersAllowed', false)])]);
  const nodes = [t('selected_tag', ''), t('bin_dump_file', ''), b('mission_settings', [b('player', [i('army', 1), ...wings.map(id => t('wing', id))]), b('player_teamB', [i('army', 2)]), mission]),
    b('imports'), b('triggers', [yes('isCategory', true), yes('is_enabled', true), ...triggers]), b('mission_objectives', [yes('isCategory', true), yes('is_enabled', true)]), b('variables', vars),
    b('dialogs'), b('airfields'), b('effects'), b('units', units), b('areas', [area('air_spawn_a', scene.playerSpawn)]), b('objLayers', [b('layer', [yes('enabled', true)]), b('layer', [yes('enabled', true)])]), b('wayPoints')];
  return { nodes, manifest: { schema: 1, module: 'air', mapId: scene.mapId, level: scene.level, difficulty, policy, aiUnits, playerBinding: scene.playerBinding,
    completionRules: { outcomeCodes: { 0: 'running', 1: 'airborne participation absent', 2: 'all named enemies killed', 3: 'survival duration reached' }, playerAbsenceGraceSeconds: policies.playerAbsentGraceSeconds,
      noMissileEvasionScore: true, clock: 'One-second dispatcher, only while an actual airborne player is present; engine binding untested.' },
    commandOwnership: 'air_tick enables each enemy attack once; no periodic override, delayed spawn, teleport, reload or repair.', validation: 'static/state checks only; game client acceptance pending', limits: scene.limitations } };
}

export async function build(scenePath, output) {
  const bytes = await readFile(scenePath), scene = JSON.parse(bytes);
  await mkdir(output, { recursive: true });
  const candidates = [];
  for (const difficulty of Object.keys(policies.profiles)) {
    const result = createMission(scene, difficulty), content = write(result.nodes), file = `air-${scene.mapId}-${difficulty}.blk`;
    const entry = { ...result.manifest, file, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), scenarioSha256: createHash('sha256').update(bytes).digest('hex'), scenarioFile: basename(scenePath) };
    for (const name of [file, `${file}.txt`]) await writeFile(resolve(output, name), content, { mode: 0o644 });
    await writeFile(resolve(output, `${file}.manifest.json`), JSON.stringify(entry, null, 2) + '\n', { mode: 0o644 });
    candidates.push(entry);
  }
  await writeFile(resolve(output, 'build-manifest.json'), JSON.stringify({ schema: 1, builtAt: new Date().toISOString(), candidates }, null, 2) + '\n', { mode: 0o644 });
  return candidates;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scenePath = resolve(process.argv[2] ?? resolve(here, '../../data/air-training-scene.json'));
  const output = resolve(process.argv[3] ?? resolve(here, '../../artifacts/private-cas-ai-research/air-build/output'));
  console.log(JSON.stringify((await build(scenePath, output)).map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })), null, 2));
}
