import { compileAiRespawns } from './ai-respawns.mjs';
import { createMission } from './mission.mjs';
import { block as b, field, int as i, matrix, text as t, real as r, bool as yes, child, value } from './training-blk.implementation.mjs';
import players from '../../../data/cas-local-player-presets.json' with { type: 'json' };
import airfields from '../../../data/cas-airfields.json' with { type: 'json' };
import policies from '../../../data/cas-ai-policies.json' with { type: 'json' };

const hint = message => b('playHint', [t('hintType', 'standard'), t('name', message), t('action', 'show'), r('time', 8), t('team', 'Both')]);
const once = (name, actions) => b(name, [yes('is_enabled', true), t('comments', 'Local client acceptance instrumentation.'),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]),
  b('events', [b('periodicEvent', [r('time', 1)])]), b('conditions'), b('actions', actions), b('else_actions')]);
function assign(node, field) {
  node.children = node.children.filter(item => item.name !== field.name);
  node.children.push(field);
}

export function createLocalMission(scene, configs, difficulty = 'standard', diagnostic = false, aircraftId = players.default, loadoutId, options = {}) {
  const respawnLocation = options.respawnLocation ?? 'air';
  if (!['air', 'airfield'].includes(respawnLocation)) throw Error('Invalid player respawn location');
  const profile = players.aircraft[aircraftId];
  if (!profile) throw Error('Unverified local player aircraft');
  const loadout = loadoutId ? profile.loadouts?.find(item => item.id === loadoutId) : profile;
  if (!loadout) throw Error('Unverified native aircraft loadout');
  const aircraft = { ...profile, ...loadout, label: profile.label };
  // The retained local diagnostic instruments named intermediate legs; room
  // front allocation is a separate path and must not remove those callbacks.
  const result = createMission(scene, configs, difficulty, { ...policies, routeMode: 'legacy-checkpoints' }), root = { children: result.nodes };
  const settings = child(root, 'mission_settings'), mission = child(settings, 'mission'), units = child(root, 'units');
  const id = `cas_japan_solo_${aircraftId}_${difficulty}${diagnostic ? '_movement_check' : ''}`;
  assign(mission, t('name', id));
  assign(mission, t('type', 'singleMission'));
  assign(mission, t('restoreType', 'manual'));
  assign(mission, t('locName', diagnostic ? '日本CAS · 地面移动诊断 · 苏-30MKK' : `日本CAS · 训练与返场 · ${aircraft.label} · ${result.manifest.preset.label}`));
  assign(mission, t('locDesc', diagnostic
    ? '移动诊断：两军主战坦克直接向B点移动。此任务用于核对原生移动动作，不运行分组战术状态机。玩家携带6枚Kh-29TD。'
    : '使用空地导弹支援友军推进并规避防空。双方各16辆地面载具，含防空。友军机场位于战区南侧约13.5千米，可返场降落。坦克连续独占B点120秒或耗尽敌方全部地面复活次数获胜。坦克45秒、防空90秒后从原出生点复活，每车额外2次。'));
  settings.children = settings.children.filter(item => item.name !== 'player_teamB');
  units.children = units.children.filter(unit => value(unit, 'name') !== 'player_2');
  if (value(mission, 'level') !== airfields.level) throw Error('Airfield belongs to another terrain');
  const home = airfields.friendly;
  units.children.push(b('objectGroups', [t('name', home.name), field('tm', 'm', home.tm), t('unit_class', home.unit_class), i('objLayer', home.objLayer),
    b('props', [i('army', home.props.army), yes('active', home.props.active)])]));
  const layers = child(root, 'objLayers');
  while (layers.children.length <= home.objLayer) layers.children.push(b('layer', [yes('enabled', true)]));
  const player = units.children.find(unit => value(unit, 'name') === 'player_1');
  assign(player, t('unit_class', aircraftId));
  assign(player, t('weapons', aircraft.weapons));
  player.children.push(...aircraft.modifications.map(id => t('modification', id)));
  const squad = units.children.find(unit => value(unit, 'name') === 'players');
  child(squad, 'props').children = [t('squad_members', 'player_1')];
  const triggers = child(root, 'triggers'), init = child(child(triggers, 'initialize'), 'actions');
  init.children = init.children.filter(action => !['missionMarkAsRespawnPoint', 'playHint'].includes(action.name));
  // Native testflight_krymsk_heli uses wait + spawnOnAirfield for a killed
  // player. Let the airport choose its authored runway slot/height; its unit
  // name is not an area target for unitRespawn.
  const respawn = delay => respawnLocation === 'airfield'
    ? [b('wait', [r('time', delay)]), b('spawnOnAirfield', [t('runwayName', home.name), t('objects', 'player_1')])]
    : [b('unitRespawn', [t('object', 'player_1'), t('target', 'air_spawn_1'), r('delay', delay)])];
  init.children.unshift(...respawn(0.01));
  init.children.push(hint(`单人CAS：${aircraft.armament}。先锋、机动、支援分批推进。`));
  child(root, 'variables').children.push(i('local_player_dead', 0), i('local_player_respawns', 0), i('local_player_alive', 0), i('local_player_pending', 1));
  const retry = once('local_player_respawn_check', [b('varSetInt', [t('var', 'local_player_pending'), i('value', 1)]), ...respawn(5), b('varModify', [t('operator', 'add'), r('value', 1), t('var', 'local_player_respawns')]), b('varSetInt', [t('var', 'local_player_dead'), i('value', 0)])]);
  assign(retry, yes('is_enabled', false));
  const deadIdle = () => [b('varCompareInt', [t('var_value', 'local_player_alive'), i('value', 0), t('comparasion_func', 'equal')]), b('varCompareInt', [t('var_value', 'local_player_pending'), i('value', 0), t('comparasion_func', 'equal')])];
  child(retry, 'conditions').children.push(...deadIdle(),
    b('varCompareInt', [t('var_value', 'local_player_dead'), i('value', 0), t('comparasion_func', 'more')]),
    b('varCompareInt', [t('var_value', 'local_player_respawns'), i('value', 3), t('comparasion_func', 'less')]),
  );
  const confirm = once('local_player_birth_confirm', [b('varSetInt', [t('var', 'local_player_pending'), i('value', 0)]), b('varSetInt', [t('var', 'local_player_dead'), i('value', 0)])]);
  assign(confirm, yes('is_enabled', false));
  child(confirm, 'conditions').children.push(b('varCompareInt', [t('var_value', 'local_player_alive'), i('value', 0), t('comparasion_func', 'more')]));
  const scan = once('local_player_respawn_scan', [
    b('getUnitsCount', [t('target', 'player_1'), t('target_type', 'isAlive'), t('var', 'local_player_alive')]),
    b('getUnitsCount', [t('target', 'player_1'), t('target_type', 'isKilled'), t('var', 'local_player_dead')]),
    b('triggerActivate', [t('target', confirm.name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'disable')]),
    b('triggerActivate', [t('target', retry.name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'disable')]),
    b('triggerActivate', [t('target', 'local_player_attempts_exhausted'), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'disable')]),
  ]);
  const exhausted = once('local_player_attempts_exhausted', [b('missionFailed')]);
  assign(exhausted, yes('is_enabled', false));
  child(exhausted, 'conditions').children.push(...deadIdle(),
    b('varCompareInt', [t('var_value', 'local_player_dead'), i('value', 0), t('comparasion_func', 'more')]),
    b('varCompareInt', [t('var_value', 'local_player_respawns'), i('value', 3), t('comparasion_func', 'equal')]),
  );
  assign(child(scan, 'props'), yes('enableAfterComplete', true));
  // Append after diagnostic trigger selection, so diagnostics retain the same safe spawn.
  // Native airfield registration targets the airport object, not a free-standing
  // room spawn area. It does not respawn or move the fixed local player.
  const registration = airfields.registration;
  init.children.push(b('missionMarkAsRespawnPoint', Object.entries(registration).map(([key, item]) =>
    key === 'tags' ? b(key, Object.entries(item).map(([tag, allowed]) => yes(tag, allowed)))
      : typeof item === 'boolean' ? yes(key, item) : typeof item === 'number' ? r(key, item) : t(key, item))));
  const center = airfields.runway.start.map((n, axis) => (n + airfields.runway.end[axis]) / 2);
  const homeCenter = home.tm[3].map((n, axis) => n + center.reduce((sum, component, basis) => sum + component * home.tm[basis][axis], 0));
  child(root, 'areas').children.push(b('friendly_airfield_return', [t('type', 'Sphere'), matrix(homeCenter, 0, [200, 200, 200]), i('objLayer', 0), b('props')]));
  init.children.push(b('missionMarkAsWaypoint', [yes('visible', true), yes('primary', false), yes('oriented', false), yes('ignoreDifficulty', false), r('scale', 1), t('target', 'friendly_airfield_return'), t('team', 'Both')]));
  // Single-player debriefing is relative to the one actual player, not a room team.
  for (const name of ['victory_a', 'eliminated_b']) {
    const actions = child(child(triggers, name), 'actions');
    actions.children = actions.children.map(action => action.name === 'missionFailed' ? b('missionCompleted') : action);
  }
  for (const name of ['victory_b', 'eliminated_a']) {
    const actions = child(child(triggers, name), 'actions');
    actions.children = actions.children.map(action => action.name === 'missionFailed' ? b('missionFailed') : action);
  }
  const replacements = diagnostic ? null : compileAiRespawns(result.manifest.groundUnits, result.manifest.defenseUnits);
  if (replacements) {
    child(root, 'areas').children.push(...replacements.areas);
    child(root, 'variables').children.push(...replacements.variables);
    triggers.children.push(...replacements.triggers);
    for (const [team, letter] of [[1, 'a'], [2, 'b']]) {
      const eliminated = child(triggers, `eliminated_${letter}`);
      child(eliminated, 'conditions').children = [b('varCompareInt', [t('var_value', replacements.exhaustedVarsByTeam[team]), i('value', 16), t('comparasion_func', 'equal')])];
    }
  }
  if (diagnostic) {
    for (const trigger of triggers.children.filter(item => item.children && item.name !== 'initialize')) assign(trigger, yes('is_enabled', false));
    triggers.children.push(once('local_direct_movement_check', [
      hint('移动诊断已执行：两军主战坦克收到直达B点指令。'),
      ...result.manifest.groundUnits.flatMap(unit => [
        b('unitSetProperties', [t('object', unit.id), t('move_type', 'navmesh'), r('speed', 25)]),
        b('unitMoveTo', [t('object', unit.id), t('target', 'objective_b'), r('speed', 25), yes('follow_target', false)]),
      ]),
    ]));
  } else {
    triggers.children.push(once('local_timer_check', [hint('CAS计时器已启动。先锋组随后开始推进。')]));
    child(child(triggers, 'tank_1_1_move_1'), 'actions').children.push(hint('友军先锋已收到向B点推进的移动指令。'));
  }
  triggers.children.push(confirm, retry, scan, exhausted);
  return { ...result, manifest: { ...result.manifest, missionId: id, localPlayer: aircraftId, weapons: aircraft.weapons,
    armament: aircraft.armament, diagnostic, respawnLocation, playerRespawnDelaySeconds: 5, aiRespawns: replacements?.metadata, airfield: { unit: home.name, unitClass: home.unit_class, position: home.tm[3], runwayLengthM: Math.hypot(...airfields.runway.start.map((n, axis) => n - airfields.runway.end[axis])), services: 'Native dynamic airfield definition; landing, repair, rearm and refuel require client verification.' }, playerSelection: 'fixed owned aircraft / local user mission',
    dateLocalizationKey: `missions/${id}/date`, validation: 'Structural and native-source checks only; movement and payload require client acceptance.' } };
}

