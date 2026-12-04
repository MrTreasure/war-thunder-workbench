import policy from '../../data/cas-ai-respawns.json' with { type: 'json' };
import { block as b, text as t, int as i, real as r, bool as yes, vector, matrix, child, value } from './blk.mjs';

const enable = target => b('triggerEnable', [t('target', target)]);
const status = (id, type) => b('unitWhenStatus', [t('object', id), t('object_type', type), t('check_objects', 'any')]);
const once = (name, enabled, condition, actions) => b(name, [yes('is_enabled', enabled),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]),
  b('events', [b('periodicEvent', [r('time', policy.clockSeconds)])]),
  b('conditions', [condition]), b('actions', actions), b('else_actions')]);

// An isolated diagnostic alternative to the tactical FSM integration. Each life
// has one death handler and one observed-live handler, each consumed once.
// No variable counters, polling dispatcher, tactical resets or timed movement
// commands. The engine performs the delay; movement requires observed birth.
// Native source: tank_pve/templates/pve_logic_template (unitRespawn,
// unitWhenStatus, triggerEnable). Multiplayer acceptance remains unverified.
export function compileBasicAiRespawns(tankUnits) {
  const areas = [], triggers = [], slots = [];
  for (const unit of tankUnits) {
    const id = value(unit, 'name'), area = `basic_${id}_rear`;
    const tm = value(unit, 'tm'), heading = Math.atan2(tm[0][2], tm[0][0]) * 180 / Math.PI;
    areas.push(b(area, [t('type', 'Sphere'), matrix(tm[3], heading, [policy.spawnRadiusMeters, policy.spawnRadiusMeters, policy.spawnRadiusMeters]), i('objLayer', 0), b('props')]));
    for (let life = 1; life <= policy.extraRespawnsPerSlot; life++) {
      const death = `basic_${id}_death_${life}`, birth = `basic_${id}_birth_${life}`;
      triggers.push(once(death, life === 1, status(id, 'isKilled'), [
        b('unitRespawn', [t('object', id), t('target', area), r('delay', policy.tankWaitSeconds), vector('offset', [0, 0, 0]), yes('resetFormation', true)]),
        enable(birth),
      ]));
      triggers.push(once(birth, false, status(id, 'isAlive'), [
        b('unitSetProperties', [t('object', id), t('move_type', 'navmesh'), r('speed', 25)]),
        b('unitMoveTo', [t('object', id), t('target', 'objective_b'), r('speed', 25), yes('follow_target', false)]),
        ...(life < policy.extraRespawnsPerSlot ? [enable(`basic_${id}_death_${life + 1}`)] : []),
      ]));
    }
    slots.push({ id, team: value(child(unit, 'props'), 'army'), area, position: tm[3], extraRespawns: policy.extraRespawnsPerSlot });
  }
  return { areas, triggers, metadata: { slots, waitSeconds: policy.tankWaitSeconds,
    timing: 'Engine unitRespawn delay; observed-live trigger issues movement once. Actual timing requires client verification.',
    gameServerAcceptance: 'pending', commandOwner: 'initialize for first life; a single observed-live handler for each replacement',
  } };
}
