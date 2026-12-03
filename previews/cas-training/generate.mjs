import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { block as b, text as t, int as i, real as r, bool as yes, matrix, write } from './blk.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const presets = {
  introduction: { label: '入门', teamSize: 16, initialA: 15, initialB: 15, reserveA: 0, reserveB: 0, defenses: 1, missile: false, holdSeconds: 120 },
  standard: { label: '标准', teamSize: 16, initialA: 15, initialB: 15, reserveA: 0, reserveB: 0, defenses: 1, missile: true, holdSeconds: 120 },
  pressure: { label: '压力', teamSize: 16, initialA: 14, initialB: 14, reserveA: 0, reserveB: 0, defenses: 2, missile: true, holdSeconds: 120 },
};

export async function normalizePlan(plan, planPath) {
  const source = plan.nativeSources.find(item => item.file.endsWith('template_japan_dom_arcade.blkx'));
  if (!source) throw new Error('Missing native spawn geometry source');
  const sourcePath = resolve(source.file), bytes = await readFile(sourcePath);
  if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('Native geometry source hash mismatch');
  const native = JSON.parse(bytes), areas = native.areas;
  const point = (name, team) => {
    const entry = areas[name];
    if (!entry?.tm || entry.tm.length !== 4) throw new Error(`Missing native anchor ${name}`);
    return { id: name, team, position: entry.tm[3], headingDeg: Math.atan2(entry.tm[0][2], entry.tm[0][0]) * 180 / Math.PI,
      provenance: { sourceURL: source.url, sourceSha256: source.sha256, area: name } };
  };
  const groundSpawns = [];
  for (const team of [1, 2]) for (let n = 0; n < 16; n++) {
    groundSpawns.push(point(`t${team}_tankSpawn0${n % 2 + 1}_zone${String(Math.floor(n / 2) + 1).padStart(2, '0')}`, team));
  }
  const objective = plan.objectives.find(item => item.id === plan.focusObjective);
  if (!objective) throw new Error('Missing focus objective');
  return { ...plan, objective, groundSpawns,
    lanes: plan.lanes.map(lane => ({ ...lane, pauseSeconds: 7,
      checkpoints: lane.points.map((position, index) => ({ position, radius: index === lane.points.length - 1 ? Math.min(45, objective.radius - 5) : 35,
        provenance: { source: index === 0 ? lane.nativeSpawnArea : objective.provenance, basis: 'Native authored endpoint, not decoded replay Y' } })),
    })),
    defenseSpawns: [1, 2].flatMap(team => [point(`t${team}_tankSpawn02_zone16`, team), point(`t${team}_tankSpawn01_zone16`, team)]),
    sourcePlan: basename(planPath),
  };
}

const act = (name, fields = []) => b(name, fields);
const set = (name, value) => act('varSetInt', [t('var', name), i('value', value)]);
const compare = (name, value, operator = 'equal') => act('varCompareInt', [t('var_value', name), i('value', value), t('comparasion_func', operator)]);
const hint = message => act('playHint', [t('hintType', 'standard'), t('name', message), t('action', 'show'), r('time', 8), i('priority', 1), t('team', 'Both')]);
const targets = (name, ids) => ids.map(id => t(name, id));
const regionCondition = (ids, area) => act('unitWhenInArea', [t('math', '2D'), t('object_type', 'isAlive'), t('check_objects', 'any'), ...targets('object', ids), t('target', area)]);
const trigger = (name, conditions, actions, elseActions = [], options = {}) => b(name, [
  yes('is_enabled', options.enabled ?? true), t('comments', options.comment ?? ''),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', options.repeat ?? false)]),
  b('events', options.init ? [b('initMission')] : options.manual ? [] : [b('periodicEvent', [r('time', options.interval ?? 1)])]),
  b('conditions', conditions), b('actions', actions), b('else_actions', elseActions),
]);
const activate = name => act('triggerActivate', [t('target', name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'doNotChange')]);
// Official tank-mission tutorial uses unitSetProperties for navmesh follow and stand.
// Always restore speed after a stop; do not rely on an engine default overriding zero.
const moveNavmesh = (id, target) => act('unitSetProperties', [t('object', id), t('target', target), t('move_type', 'navmesh'), r('speed', 25)]);
const stop = id => act('unitSetProperties', [t('object', id), t('move_type', 'stand'), r('speed', 0)]);
const attack = (id, enemyIds) => act('unitAttackTarget', [yes('playerAttracted', false), t('object', id), ...targets('target', enemyIds), t('weaponType', 'all')]);
const squad = (name, ids) => b('squad', [t('name', name), matrix([0, 0, 0]), b('props', targets('squad_members', ids))]);
const area = (name, position, radius = 35, yaw = 0, type = 'Sphere', halfHeight = 80) => b(name, [t('type', type), matrix(position, yaw, [radius, type === 'Cylinder' ? halfHeight : radius, radius]), i('objLayer', 0), b('props')]);

function placeholder(name, team, spawn) {
  return b('armada', [t('name', name), matrix(spawn.position, spawn.headingDeg ?? 0), t('unit_class', 'dummy_plane'), i('objLayer', 1),
    yes('closed_waypoints', false), b('props', [i('army', team), i('count', 1), b('plane', [t('ai_skill', 'NORMAL'), t('task', 'FLY_WAYPOINT')])]), b('way')]);
}
function tank(name, team, config, spawn) {
  const props = [i('army', team), i('count', 1), t('attack_type', 'fire_at_will'), yes('targetAir', false), yes('targetGnd', true), yes('isDelayed', false)];
  return b('tankModels', [t('name', name), matrix(spawn.position, spawn.headingDeg ?? 0), t('unit_class', config.unitClass), i('objLayer', 1), yes('closed_waypoints', false), yes('applyAllMods', false), b('props', props), b('way')]);
}
function defense(name, team, config, spawn) {
  return b('tankModels', [t('name', name), matrix(spawn.position, spawn.headingDeg ?? 0), t('unit_class', config.unitClass), i('objLayer', 1),
    ...(config.bullet ? [t('bullets0', config.bullet), i('bulletsCount0', config.ammunition)] : []),
    yes('applyAllMods', false), b('props', [i('army', team), i('count', 1), t('attack_type', 'fire_at_will'), yes('use_search_radar', true), yes('targetAir', true), yes('targetGnd', false)]), b('way')]);
}
function spawnAction(team, target) {
  return act('missionMarkAsRespawnPoint', [t('loc_name', team === 1 ? 'CAS / Team A air spawn' : 'Observer / Team B air spawn'),
    yes('spawnEffect', false), yes('isStrictSpawn', false), yes('isAirfield', false), yes('isUnit', false), yes('forceCreate', false),
    yes('useExisting', false), yes('isIndividual', false), yes('onlyOnePlayerPerSpawnPoint', false), yes('canSpawnOnNeutral', false),
    yes('showOnMap', true), r('radius', -1), t('target', target), t('team', team === 1 ? 'A' : 'B'),
    b('tags', [yes('air', true), yes('type_fighter', true), yes('type_assault', true), yes('type_bomber', true), yes('type_interceptor', true), yes('type_aa_fighter', true), yes('type_light_bomber', true), yes('type_frontline_bomber', true), yes('type_longrange_bomber', true), yes('helicopter', true), yes('type_attack_helicopter', true), yes('type_utility_helicopter', true)]),
  ]);
}

export function createMission(scene, configs, difficulty) {
  const preset = presets[difficulty];
  if (!preset || scene.schema !== 1 || scene.level !== 'levels/avg_japan.bin') throw new Error('Unexpected scenario or difficulty');
  if (scene.objective.position.some(x => !Number.isFinite(x)) || !scene.objective.provenance) throw new Error('Unproven objective coordinates');
  const areas = [], units = [], triggers = [], variables = [], records = [];
  const idsByTeam = { 1: [], 2: [] }, initial = [], reserve = [];
  const airSpawns = scene.airSpawns;
  for (const team of [1, 2]) {
    const spawn = airSpawns.find(s => s.team === team);
    if (!spawn || !spawn.provenance) throw new Error('Missing native air spawn');
    const name = `air_spawn_${team}`;
    areas.push(area(name, spawn.position, 35, spawn.headingDeg));
    units.push(placeholder(`player_${team}`, team, spawn));
  }
  areas.push(area('objective_b', scene.objective.position, scene.objective.radius, 0, 'Cylinder', scene.objective.halfHeight));
  for (const team of [1, 2]) {
    const count = preset[`initial${team === 1 ? 'A' : 'B'}`], reserves = preset[`reserve${team === 1 ? 'A' : 'B'}`];
    const spawns = scene.groundSpawns.filter(s => s.team === team);
    const lanes = scene.lanes.filter(l => l.team === team);
    if (spawns.length < count + reserves || lanes.length < 2) throw new Error(`Need native ground spawns and two lanes for team ${team}`);
    for (let n = 0; n < count + reserves; n++) {
      const id = `tank_${team}_${n + 1}`, spawn = spawns[n], lane = lanes[n % lanes.length];
      if (!spawn.provenance || spawn.position.some(v => !Number.isFinite(v))) throw new Error('Unproven spawn');
      // Candidate durations informed by observed short/median/long pauses, not fitted probabilities.
      const pauseSeconds = [4, 7, 13, 25, 40][(n + team - 1) % 5];
      const record = { id, team, unitClass: (team === 1 ? configs.friendlyTank : configs.enemyTank).unitClass, reserve: n >= count, spawn, laneId: lane.id, pauseSeconds };
      records.push(record); idsByTeam[team].push(id); (record.reserve ? reserve : initial).push(id);
      variables.push(i(`${id}_phase`, record.reserve ? -1 : 0));
      units.push(tank(id, team, team === 1 ? configs.friendlyTank : configs.enemyTank, spawn));
      let previous = null;
      for (const [step, checkpoint] of lane.checkpoints.entries()) {
        if (!checkpoint.provenance || checkpoint.position.some(v => !Number.isFinite(v))) throw new Error('Route checkpoint requires native XYZ provenance');
        const areaId = `${id}_checkpoint_${step}`, trig = `${id}_arrive_${step}`;
        areas.push(area(areaId, checkpoint.position, checkpoint.radius ?? 45));
        if (previous) {
          // The previous endpoint is reached, then a bounded pause ends before the next leg.
          triggers.push(trigger(previous.trig, [compare(`${id}_phase`, step - 1), regionCondition([id], previous.areaId)], [set(`${id}_phase`, step), stop(id), act('wait', [r('time', pauseSeconds)]), moveNavmesh(id, areaId)], [], { enabled: true }));
        }
        previous = { trig, areaId };
      }
      if (!previous) throw new Error('Empty lane');
      triggers.push(trigger(previous.trig, [compare(`${id}_phase`, lane.checkpoints.length - 1), regionCondition([id], previous.areaId)], [set(`${id}_phase`, lane.checkpoints.length), stop(id)], [], { enabled: true }));
      record.firstArea = `${id}_checkpoint_0`;
    }
  }
  for (const team of [1, 2]) units.push(squad(`ground_${team}`, idsByTeam[team]));
  units.push(squad('players', ['player_1', 'player_2']));
  const defenseRecords = [], allGroundByTeam = { 1: [...idsByTeam[1]], 2: [...idsByTeam[2]] };
  for (const team of [1, 2]) for (let n = 0; n < preset.defenses; n++) {
    const spawn = scene.defenseSpawns.filter(s => s.team === team)[n];
    if (!spawn?.provenance) throw new Error('Missing native defense spawn');
    const name = `defense_${team}_${n + 1}`, config = team === 1 ? configs.friendlyGunDefense : preset.missile && n === 0 ? configs.missileDefense : configs.gunDefense;
    units.push(defense(name, team, config, spawn)); allGroundByTeam[team].push(name);
    defenseRecords.push({ id: name, team, unitClass: config.unitClass, spawn });
  }
  for (const team of [1, 2]) if (allGroundByTeam[team].length !== preset.teamSize) throw new Error('Each side must contain exactly sixteen ground vehicles including air defense');
  const init = [spawnAction(1, 'air_spawn_1'), spawnAction(2, 'air_spawn_2'),
    ...(reserve.length ? [act('unitPutToSleep', targets('target', reserve))] : []),
    act('missionMarkAsWaypoint', [yes('visible', true), yes('primary', true), yes('oriented', false), yes('ignoreDifficulty', false), r('scale', 1), t('target', 'objective_b'), t('team', 'Both')]),
    hint(`CAS Japan ${preset.label}: choose Team A. AI ground forces contest B. Continuous unopposed presence ${preset.holdSeconds}s wins. Restart session to reset.`),
  ];
  for (const record of records) {
    init.push(act('unitSetProperties', [t('object', record.id), r('accuracy', 0.7), r('maxDeviationAngle', 1.5), yes('checkVisibilityTarget', true), r('visibilityTreeTransparencyThreshold', 0.01), r('adaptiveAccuracyTime', 0.15), yes('destroyRIByCollision', true), yes('advancedCollisionAvoidance', true), yes('ignoreCollisions', false)]));
    if (!record.reserve) init.push(moveNavmesh(record.id, record.firstArea));
  }
  triggers.unshift(trigger('initialize', [], init, [], { init: true }));
  if (reserve.length) triggers.push(trigger('release_finite_reserves', [], [act('wait', [r('time', preset.reserveDelay)]), act('unitWakeUp', targets('target', reserve)), ...records.filter(x => x.reserve).flatMap(x => [set(`${x.id}_phase`, 0), moveNavmesh(x.id, x.firstArea)]), hint('Finite ground reinforcements have entered. There are no further ground respawns.')], [], { init: true }));
  for (const team of [1, 2]) {
    for (const record of records.filter(x => x.team === team)) {
      triggers.push(trigger(`${record.id}_attack`, [compare(`${record.id}_phase`, -1, 'more')], [attack(record.id, allGroundByTeam[team === 1 ? 2 : 1])], [], { repeat: true, interval: 5 }));
    }
    const letter = team === 1 ? 'a' : 'b', other = team === 1 ? 'b' : 'a';
    variables.push(i(`present_${letter}`, 0), i(`hold_${letter}`, 0), i(`killed_${letter}`, 0));
    // Called sequentially by objective_tick, avoiding cross-trigger ordering assumptions.
    triggers.push(trigger(`scan_${letter}`, [regionCondition(idsByTeam[team], 'objective_b')], [set(`present_${letter}`, 1)], [set(`present_${letter}`, 0)], { manual: true, enabled: false }));
    triggers.push(trigger(`progress_${letter}`, [compare(`present_${letter}`, 1), compare(`present_${other}`, 0)], [act('varModify', [t('operator', 'add'), r('value', 1), t('var', `hold_${letter}`)])], [set(`hold_${letter}`, 0)], { manual: true, enabled: false }));
    triggers.push(trigger(`victory_${letter}`, [compare(`hold_${letter}`, preset.holdSeconds - 1, 'more')], [hint(`Team ${letter.toUpperCase()} secured B.`), act('missionFailed', [t('team', team === 1 ? 'B' : 'A'), i('debriefingTimer', 5), yes('timer', true)])], [], { repeat: true }));
    triggers.push(trigger(`count_losses_${letter}`, [], [act('getUnitsCount', [...targets('target', allGroundByTeam[team]), t('target_type', 'isKilled'), t('var', `killed_${letter}`)])], [], { repeat: true, interval: 3 }));
    triggers.push(trigger(`eliminated_${letter}`, [compare(`killed_${letter}`, preset.teamSize)], [hint(`Team ${letter.toUpperCase()} has lost all sixteen ground vehicles.`), act('missionFailed', [t('team', team === 1 ? 'A' : 'B'), i('debriefingTimer', 5), yes('timer', true)])], [], { repeat: true }));
  }
  triggers.push(trigger('objective_tick', [], [activate('scan_a'), activate('scan_b'), activate('progress_a'), activate('progress_b')], [], { repeat: true, interval: 1 }));
  const mission = b('mission', [t('name', `cas_japan_${difficulty}`), t('type', 'event'), t('level', scene.level), t('environment', 'Day'), t('weather', 'clear'), t('locName', `CAS Japan / ${preset.label} / candidate`),
    yes('isLimitedFuel', true), yes('isLimitedAmmo', true), r('deathPenaltyMul', 0), yes('isBotsAllowed', false), yes('useTankBots', false), yes('allowEmptyTeams', true), i('timeLimit', 20),
    b('allowedUnitTypes', [yes('isAirplanesAllowed', true), yes('isTanksAllowed', false), yes('isShipsAllowed', false), yes('isHelicoptersAllowed', true)]),
  ]);
  const nodes = [t('selected_tag', ''), t('bin_dump_file', ''), b('mission_settings', [b('player', [i('army', 1), t('wing', 'player_1')]), b('player_teamB', [i('army', 2), t('wing', 'player_2')]), mission]),
    b('imports'), b('triggers', [yes('isCategory', true), yes('is_enabled', true), ...triggers]), b('mission_objectives', [yes('isCategory', true), yes('is_enabled', true)]),
    b('variables', variables), b('dialogs'), b('airfields'), b('effects'), b('units', units), b('areas', areas), b('objLayers', [b('layer', [yes('enabled', true)]), b('layer', [yes('enabled', true)])]), b('wayPoints'),
  ];
  return { nodes, manifest: { schema: 1, difficulty, preset, level: scene.level, playerSelection: 'hangar / multiplayer URL mission; choose Team A', groundUnits: records, defenseUnits: defenseRecords, totalGroundByTeam: Object.fromEntries([1, 2].map(team => [team, allGroundByTeam[team].length])), captureRule: 'exclusive alive named main battle tank presence; contested or empty resets continuous hold; scripted, not claimed native capture', validation: 'static only; client acceptance pending', limits: scene.warnings ?? [] } };
}

export async function build(scenePath, output) {
  const sceneBytes = await readFile(scenePath), plan = JSON.parse(sceneBytes);
  const scene = plan.focusObjective ? await normalizePlan(plan, scenePath) : plan;
  const configs = JSON.parse(await readFile(resolve(here, 'data/units.json')));
  await mkdir(output, { recursive: true });
  const results = [];
  for (const name of Object.keys(presets)) {
    const result = createMission(scene, configs, name), content = write(result.nodes), file = `cas-japan-${name}.blk`;
    const entry = { ...result.manifest, file, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), scenarioSha256: createHash('sha256').update(sceneBytes).digest('hex'), scenarioFile: basename(scenePath) };
    await writeFile(resolve(output, file), content, { mode: 0o644 });
    await writeFile(resolve(output, `${file}.txt`), content, { mode: 0o644 });
    await writeFile(resolve(output, `${file}.manifest.json`), `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o644 });
    results.push(entry);
  }
  await writeFile(resolve(output, 'build-manifest.json'), `${JSON.stringify({ schema: 1, builtAt: new Date().toISOString(), candidates: results }, null, 2)}\n`, { mode: 0o644 });
  await writeFile(resolve(output, 'README-zh-CN.txt'), await readFile(resolve(here, 'USER-README.txt')), { mode: 0o644 });
  return results;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scenePath = process.argv[2] ?? resolve(here, 'data/japan-scene.json');
  const output = process.argv[3] ?? resolve(here, '../../artifacts/private-cas-ai-research/cas-build/output');
  const built = await build(resolve(scenePath), resolve(output));
  console.log(JSON.stringify(built.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })), null, 2));
}
