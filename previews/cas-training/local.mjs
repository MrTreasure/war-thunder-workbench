import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createMission } from './generate.mjs';
import { block as b, text as t, real as r, bool as yes, child, value, write, parse } from './blk.mjs';
import players from '../../data/cas-local-player-presets.json' with { type: 'json' };

const hint = message => b('playHint', [t('hintType', 'standard'), t('name', message), t('action', 'show'), r('time', 8), t('team', 'Both')]);
const once = (name, actions) => b(name, [yes('is_enabled', true), t('comments', 'Local client acceptance instrumentation.'),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]),
  b('events', [b('periodicEvent', [r('time', 1)])]), b('conditions'), b('actions', actions), b('else_actions')]);
function assign(node, field) {
  node.children = node.children.filter(item => item.name !== field.name);
  node.children.push(field);
}

export function createLocalMission(scene, configs, difficulty = 'standard', diagnostic = false, aircraftId = players.default) {
  const aircraft = players.aircraft[aircraftId];
  if (!aircraft) throw Error('Unverified local player aircraft');
  const result = createMission(scene, configs, difficulty), root = { children: result.nodes };
  const settings = child(root, 'mission_settings'), mission = child(settings, 'mission'), units = child(root, 'units');
  const id = `cas_japan_solo_${aircraftId}_${difficulty}${diagnostic ? '_movement_check' : ''}`;
  assign(mission, t('name', id));
  assign(mission, t('type', 'singleMission'));
  assign(mission, t('locName', diagnostic ? '日本CAS · 地面移动诊断 · 苏-30MKK' : `日本CAS · 单人 · ${aircraft.label} · ${result.manifest.preset.label}`));
  assign(mission, t('locDesc', diagnostic
    ? '移动诊断：两军主战坦克直接向B点移动。此任务用于核对原生移动动作，不运行分组战术状态机。玩家携带6枚Kh-29TD。'
    : '使用空地导弹支援友军推进并规避防空。双方各16辆地面载具，含防空。坦克连续独占B点120秒或歼灭敌方全部地面载具获胜。'));
  settings.children = settings.children.filter(item => item.name !== 'player_teamB');
  units.children = units.children.filter(unit => value(unit, 'name') !== 'player_2');
  const player = units.children.find(unit => value(unit, 'name') === 'player_1');
  assign(player, t('unit_class', aircraftId));
  assign(player, t('weapons', aircraft.weapons));
  player.children.push(...aircraft.modifications.map(id => t('modification', id)));
  const squad = units.children.find(unit => value(unit, 'name') === 'players');
  child(squad, 'props').children = [t('squad_members', 'player_1')];
  const triggers = child(root, 'triggers'), init = child(child(triggers, 'initialize'), 'actions');
  init.children = init.children.filter(action => !['missionMarkAsRespawnPoint', 'playHint'].includes(action.name));
  init.children.push(hint(`单人CAS：${aircraft.armament}。先锋、机动、支援分批推进。`), b('unitSetProperties', [t('object', 'player_1'), r('speed', 850)]));
  // Single-player debriefing is relative to the one actual player, not a room team.
  for (const name of ['victory_a', 'eliminated_b']) {
    const actions = child(child(triggers, name), 'actions');
    actions.children = actions.children.map(action => action.name === 'missionFailed' ? b('missionCompleted') : action);
  }
  for (const name of ['victory_b', 'eliminated_a']) {
    const actions = child(child(triggers, name), 'actions');
    actions.children = actions.children.map(action => action.name === 'missionFailed' ? b('missionFailed') : action);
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
  return { ...result, manifest: { ...result.manifest, missionId: id, localPlayer: aircraftId, weapons: aircraft.weapons,
    armament: aircraft.armament, diagnostic, playerSelection: 'fixed owned aircraft / local user mission',
    dateLocalizationKey: `missions/${id}/date`, validation: 'Structural and native-source checks only; movement and payload require client acceptance.' } };
}

export async function buildLocal(output) {
  const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
  const configs = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
  await mkdir(output, { recursive: true });
  const items = [];
  for (const diagnostic of [false, true]) {
    const result = createLocalMission(scene, configs, 'standard', diagnostic), content = write(result.nodes);
    parse(content);
    const digest = createHash('sha256').update(content).digest('hex');
    const file = `cas-japan-solo-su30mkk${diagnostic ? '-movement-check' : '-standard'}.${digest.slice(0, 16)}.blk`;
    await writeFile(resolve(output, file), content, { mode: 0o644 });
    items.push({ file, sha256: digest, bytes: Buffer.byteLength(content), ...result.manifest });
  }
  await writeFile(resolve(output, 'manifest.json'), JSON.stringify({ schemaVersion: 1, items }, null, 2) + '\n');
  return items;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await buildLocal(resolve(process.argv[2] ?? 'artifacts/private-cas-ai-research/cas-build/local-output')), null, 2));
}
