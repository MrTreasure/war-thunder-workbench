import { createMission } from './mission.mjs';
import { compileBasicAiRespawns } from './basic-respawns.mjs';
import { block as b, text as t, int as i, real as r, bool as yes, field, matrix, child, value } from './blk.mjs';
import airfields from '../../data/cas-room-airfields.json' with { type: 'json' };

const title = '战雷工作台 · CAS军演 · 日本';
const assign = (node, entry) => {
  node.children = node.children.filter(item => item.name !== entry.name);
  node.children.push(entry);
};
const hint = message => b('playHint', [t('hintType', 'standard'), t('name', message), t('action', 'show'), r('time', 8), t('team', 'Both')]);
const registrationFields = object => Object.entries(object).map(([key, item]) =>
  key === 'tags' ? b(key, Object.entries(item).map(([tag, allowed]) => yes(tag, allowed)))
    : typeof item === 'boolean' ? yes(key, item) : typeof item === 'number' ? r(key, item) : t(key, item));

// Native tank_base_logic_template represents players as individual named
// dummy_plane armadas, count=1 and props.player=true, with a wing per armada.
// Never turn the two legacy placeholders into a claimed 32-player room.
function playerSlot(name, team, spawn) {
  return b('armada', [t('name', name), matrix(spawn.position, spawn.headingDeg), t('unit_class', 'dummy_plane'), i('objLayer', 1),
    yes('closed_waypoints', false), yes('isShipSpline', false), r('shipTurnRadius', 100),
    b('props', [i('army', team), i('count', 1), yes('player', true),
      b('plane', [t('ai_skill', 'NORMAL'), t('task', 'FLY_WAYPOINT')])]), b('way')]);
}

/** Pure URL/custom-battle factory. No fixed owned aircraft, loadout or player
 * respawn script. Native room selection and servicing require client acceptance.
 */
export function createRoomMission(scene, configs, difficulty = 'standard') {
  const result = createMission(scene, configs, difficulty), root = { children: result.nodes };
  const settings = child(root, 'mission_settings'), mission = child(settings, 'mission');
  const units = child(root, 'units'), triggers = child(root, 'triggers');
  const init = child(child(triggers, 'initialize'), 'actions');
  if (value(mission, 'level') !== airfields.level) throw Error('Room airfields belong to another terrain');
  const missionId = `wt_cas_exercise_japan_${difficulty}`;
  // Use the exact gameplay-header family accepted in the 665-trigger URL
  // baseline; do not reintroduce unrelated legacy single-player flags.
  mission.children = [t('name', missionId), t('type', 'domination'), t('level', scene.level), t('environment', 'Day'), t('weather', 'hazy'),
    yes('gt_versus', true), i('scoreLimit', airfields.missionDefaults.scoreLimit), yes('allowEmptyTeams', true),
    i('maxRespawns', airfields.missionDefaults.maxRespawns), yes('noRespawns', airfields.missionDefaults.noRespawns)];
  assign(mission, t('name', missionId));
  // Japan native DOM + community MP templates use domination. gt_versus
  // is the established custom PvP flag; no native capture/ticket imports here.
  assign(mission, t('type', 'domination'));
  assign(mission, yes('gt_versus', true));
  // Native Japan domination and the checked community MP templates include a
  // positive scoreLimit. Its omission is a source-backed header discrepancy;
  // this candidate still needs server startup confirmation.
  assign(mission, i('scoreLimit', airfields.missionDefaults.scoreLimit));
  // Native UNLIMITED is -2; -1 only permits one use of each crew.
  assign(mission, i('maxRespawns', airfields.missionDefaults.maxRespawns));
  assign(mission, yes('noRespawns', airfields.missionDefaults.noRespawns));
  assign(mission, t('locName', title));
  assign(mission, t('locDesc', `${title} · ${result.manifest.preset.label}。双方玩家均可加入，自选机库载具、挂载与出生点。每方16辆地面AI，${result.manifest.preset.defenses ? '含防空' : '无防空'}；坦克分流至A、B、C，部分侧翼支援响应B点公开占领状态。玩家无限复活；坦克45秒、防空90秒原点补位，每车额外2次。连续独占B点120秒或耗尽敌方地面生命获胜。`));

  const playerIds = { 1: [], 2: [] };
  units.children = units.children.filter(unit => !['player_1', 'player_2', 'players'].includes(value(unit, 'name')));
  for (const team of [1, 2]) {
    const spawn = scene.airSpawns.find(item => item.team === team);
    const setting = child(settings, team === 1 ? 'player' : 'player_teamB');
    setting.children = [i('army', team)];
    for (let slot = 1; slot <= airfields.playerSlots.perTeam; slot++) {
      const id = `room_player_${team}_${String(slot).padStart(2, '0')}`;
      playerIds[team].push(id);
      setting.children.push(t('wing', id));
      units.children.push(playerSlot(id, team, spawn));
    }
  }
  units.children.push(b('squad', [t('name', 'players'), matrix([0, 0, 0]),
    b('props', [...playerIds[1], ...playerIds[2]].map(id => t('squad_members', id)))]));

  init.children = init.children.filter(action => action.name !== 'playHint');
  // Keep the original scene's native air positions for fixed-wing room spawns.
  // Helicopters use their authored helipads, rather than the aircraft air spawn.
  for (const action of init.children.filter(item => item.name === 'missionMarkAsRespawnPoint')) {
    const team = value(action, 'team');
    assign(action, t('loc_name', `CAS / ${team === 'A' ? 'A方' : 'B方'}空中出生`));
    const tags = child(action, 'tags');
    for (const tag of ['helicopter', 'type_attack_helicopter', 'type_utility_helicopter']) assign(tags, yes(tag, false));
  }
  const layers = child(root, 'objLayers');
  for (const entry of airfields.entries) {
    const unit = entry.unit;
    while (layers.children.length <= unit.objLayer) layers.children.push(b('layer', [yes('enabled', true)]));
    units.children.push(b('objectGroups', [t('name', unit.name), field('tm', 'm', unit.tm), t('unit_class', unit.unit_class), i('objLayer', unit.objLayer),
      b('props', [i('army', unit.props.army), yes('active', unit.props.active), ...(unit.props.isDelayed ? [yes('isDelayed', true)] : [])])]));
    if (unit.props.isDelayed) init.children.push(b('unitWakeUp', [t('target', unit.name)]));
    init.children.push(b('missionMarkAsRespawnPoint', registrationFields(entry.registration)));
  }
  init.children.push(hint(`${title}：双方均可加入，自选机库飞机/直升机、挂载与出生点。支援本方AI夺取B点；友军机场和直升机坪可返场。`));

  const replacements = compileBasicAiRespawns(units.children.filter(unit => unit.name === 'tankModels'), {
    tacticalState: true, tacticalRecords: result.manifest.groundUnits, stationaryIds: result.manifest.defenseUnits.map(unit => unit.id),
  });
  child(root, 'areas').children.push(...replacements.areas);
  child(root, 'variables').children.push(...replacements.variables);
  triggers.children.push(...replacements.triggers);
  for (const [team, letter] of [[1, 'a'], [2, 'b']]) {
    const eliminated = child(triggers, `eliminated_${letter}`);
    child(eliminated, 'conditions').children = [b('varCompareInt', [t('var_value', replacements.exhaustedVarsByTeam[team]), i('value', 16), t('comparasion_func', 'equal')])];
    const actions = child(eliminated, 'actions');
    actions.children = actions.children.map(action => action.name === 'playHint' ? hint(`${team === 1 ? 'A' : 'B'}方全部16个地面席位已耗尽复活次数。`) : action);
  }
  return { ...result, manifest: { ...result.manifest, missionId, title, mode: 'custom-battle', scoreLimit: airfields.missionDefaults.scoreLimit,
    playerSelection: 'native hangar / multiplayer URL mission; either team may join',
    playerSlots: { total: 32, perTeam: 16, countPerArmada: 1, idsByTeam: playerIds, admission: 'Room settings govern actual admission; generated wings are not a multiplayer client test.' },
    maxPlayerRespawns: airfields.missionDefaults.maxRespawns,
    playerRespawnCountScope: 'Native unlimited respawns; host room options may override mission defaults.',
    playerRespawnDelaySeconds: null,
    playerRespawnDelayScope: 'Native room respawn selection and host settings control timing; no universal scripted countdown.',
    aiRespawns: replacements.metadata,
    airfields: { entries: airfields.entries.map(entry => ({ kind: entry.kind, unit: entry.unit.name, team: entry.unit.props.army, unitClass: entry.unit.unit_class, position: entry.unit.tm[3] })), sources: airfields.sources, validation: airfields.serviceValidation },
    playerRespawnImplementation: 'Native room respawn selection only; no player unitRespawn, unitRestore or force-to-respawn action.',
    validation: 'Structural/source verification only; room admission, native loadout/spawn selection, actual delay and servicing require client acceptance.',
  } };
}
