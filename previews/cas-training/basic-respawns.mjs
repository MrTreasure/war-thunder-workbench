import policy from '../../data/cas-ai-respawns.json' with { type: 'json' };
import { block as b, text as t, int as i, real as r, bool as yes, vector, matrix, child, value } from './blk.mjs';

const enable = target => b('triggerEnable', [t('target', target)]);
const status = (id, type) => b('unitWhenStatus', [t('object', id), t('object_type', type), t('check_objects', 'any')]);
// Native cta/stalingrad_bfd_norespawn uses this exact alive-count predicate.
// Checking current absence also protects a slot with a historical killed count.
const noLivingUnit = id => b('unitWhenCountMatches', [t('object_type', 'isAlive'), i('object_marking', 0), t('func', 'less'), i('value', 1), t('object', id)]);
const set = (name, value) => b('varSetInt', [t('var', name), i('value', value)]);
const increment = name => b('varModify', [t('var', name), t('operator', 'add'), r('value', 1)]);
const resetFields = ['phase', 'leg', 'command', 'launch_elapsed', 'pause_elapsed', 'dead', 'inside_b', 'outside_b_elapsed'];
const once = (name, enabled, condition, actions) => b(name, [yes('is_enabled', enabled),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]),
  b('events', [b('periodicEvent', [r('time', policy.clockSeconds)])]),
  b('conditions', Array.isArray(condition) ? condition : [condition]), b('actions', actions), b('else_actions')]);

// Each life has one death handler and one observed-live handler, consumed once.
// Direct mode moves observed replacements toward B for isolated diagnostics.
// Tactical mode resets the unit FSM, retaining its existing command owner, and
// counts the terminal death once. The engine performs the respawn delay.
// Native source: tank_pve/templates/pve_logic_template (unitRespawn,
// unitWhenStatus, triggerEnable). Multiplayer acceptance remains unverified.
export function compileBasicAiRespawns(tankUnits, { tacticalState = false, tacticalRecords = [], stationaryIds = [] } = {}) {
  const areas = [], triggers = [], slots = [], variables = [];
  const records = new Map(tacticalRecords.map(record => [record.id, record])), stationary = new Set(stationaryIds);
  const exhaustedVarsByTeam = {};
  if (tacticalState) for (const team of [1, 2]) {
    exhaustedVarsByTeam[team] = `ai_respawn_team${team}_exhausted`;
    variables.push(i(exhaustedVarsByTeam[team], 0));
  }
  for (const unit of tankUnits) {
    const id = value(unit, 'name'), area = `basic_${id}_rear`, team = value(child(unit, 'props'), 'army');
    const record = records.get(id), wait = stationary.has(id) ? policy.defenseWaitSeconds : policy.tankWaitSeconds;
    const finalDeath = `basic_${id}_exhausted`;
    const deathConditions = () => tacticalState ? [status(id, 'isKilled'), noLivingUnit(id)] : status(id, 'isKilled');
    const tm = value(unit, 'tm'), heading = Math.atan2(tm[0][2], tm[0][0]) * 180 / Math.PI;
    areas.push(b(area, [t('type', 'Sphere'), matrix(tm[3], heading, [policy.spawnRadiusMeters, policy.spawnRadiusMeters, policy.spawnRadiusMeters]), i('objLayer', 0), b('props')]));
    for (let life = 1; life <= policy.extraRespawnsPerSlot; life++) {
      const death = `basic_${id}_death_${life}`, birth = `basic_${id}_birth_${life}`;
      triggers.push(once(death, life === 1, deathConditions(), [
        b('unitRespawn', [t('object', id), t('target', area), r('delay', wait), vector('offset', [0, 0, 0]), yes('resetFormation', true)]),
        enable(birth),
      ]));
      triggers.push(once(birth, false, status(id, 'isAlive'), [
        ...(tacticalState ? stationary.has(id) ? [] : [
          ...resetFields.map(field => set(`${id}_${field}`, 0)),
          ...(record?.targetVariable ? [b('varSetString', [t('var', record.targetVariable), t('value', record.homeAreaId)])] : []),
        ] : [
          b('unitSetProperties', [t('object', id), t('move_type', 'navmesh'), r('speed', 25)]),
          b('unitMoveTo', [t('object', id), t('target', 'objective_b'), r('speed', 25), yes('follow_target', false)]),
        ]),
        ...(life < policy.extraRespawnsPerSlot ? [enable(`basic_${id}_death_${life + 1}`)] : []),
        ...(tacticalState && life === policy.extraRespawnsPerSlot ? [enable(finalDeath)] : []),
      ]));
    }
    if (tacticalState) triggers.push(once(finalDeath, policy.extraRespawnsPerSlot === 0, deathConditions(), [increment(exhaustedVarsByTeam[team])]));
    slots.push({ id, team, area, position: tm[3], waitSeconds: wait, kind: stationary.has(id) ? 'defense' : 'tank', extraRespawns: policy.extraRespawnsPerSlot });
  }
  return { areas, triggers, variables, exhaustedVarsByTeam, metadata: { slots, waitSeconds: policy.tankWaitSeconds, tacticalState, policy,
    perTeamSlots: Object.fromEntries([1, 2].map(team => [team, slots.filter(slot => slot.team === team).length])),
    maxAliveGroundPerTeam: 16, exhaustedVarsByTeam,
    timing: 'Engine unitRespawn delay; observed-live trigger confirms birth. Actual timing requires client verification.',
    gameServerAcceptance: 'pending', commandOwner: tacticalState ? 'Birth resets only this unit FSM; tactical_tick remains the sole movement/attack owner.' : 'initialize for first life; a single observed-live handler for each replacement',
    elimination: tacticalState ? 'Only a death after the final confirmed replacement increments team exhaustion, once per slot.' : null,
  } };
}
