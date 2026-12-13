import { block as b, text as t, int as i, real as r, bool as yes } from './training-blk.implementation.mjs';

export const UNIT_PHASE = Object.freeze({ waiting: 0, moving: 1, dwelling: 2, engaging: 3 });
export const GROUP_STATE = Object.freeze({ waiting: 0, active: 1, regrouping: 2 });
const a = (name, fields = []) => b(name, fields);
const set = (name, value) => a('varSetInt', [t('var', name), i('value', value)]);
const inc = name => a('varModify', [t('operator', 'add'), r('value', 1), t('var', name)]);
const cmp = (name, value, op = 'equal') => a('varCompareInt', [t('var_value', name), i('value', value), t('comparasion_func', op)]);
const call = name => a('triggerActivate', [t('target', name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'disable')]);
const stop = id => a('unitSetProperties', [t('object', id), t('move_type', 'stand'), r('speed', 0)]);
const stableIndex = text => [...text].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 7);
// Restore movement after stand, then give the area destination through the
// native unitMoveTo action. The tutorial's properties.target is a unit target.
const move = (id, target) => [
  a('unitSetProperties', [t('object', id), t('move_type', 'navmesh'), r('speed', 25)]),
  a('unitMoveTo', [t('object', id), t('target', target), r('speed', 25), yes('follow_target', false)]),
];
const trigger = (name, conditions, actions, elseActions = []) => b(name, [yes('is_enabled', false), t('comments', 'Tactical dispatcher only; no asynchronous actions.'),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]), b('events', [b('periodicEvent', [r('time', 1)])]), b('conditions', conditions), b('actions', actions), b('else_actions', elseActions)]);

export function planTactics(scene, records, difficulty, registry) {
  const policy = registry.profiles[difficulty];
  if (!policy || registry.schemaVersion !== 1 || registry.clockSeconds !== 1) throw new Error('Invalid tactical policy');
  const side = Object.fromEntries((scene.tacticalObjectives ?? []).map(x => [x.id, x]));
  const distributed = registry.routeMode === 'native-fronts', allocation = registry.frontAllocation;
  const objectives = { ...side, B: scene.objective };
  if (distributed) for (const record of records) {
    const match = /Spawn0([12])_zone(\d+)$/.exec(record.spawn.id);
    if (!match) throw Error('Distributed fronts require native spawn column/zone IDs');
    const column = Number(match[1]), zone = Number(match[2]);
    const flank = record.team === 1 ? (column === 1 ? 'A' : 'C') : (column === 1 ? 'C' : 'A');
    record.homeObjective = zone <= allocation.directBThroughZone ? 'B' : flank;
    record.supportToB = zone > allocation.directBThroughZone && zone <= allocation.supportThroughZone;
    record.targetVariable = `${record.id}_goal_area`;
    record.homeAreaId = `${record.id}_checkpoint_0`;
    record.supportAreaId = `${record.id}_support_b`;
  }
  const cell = (record, objectiveId, peers) => {
    const objective = objectives[objectiveId];
    if (!objective?.provenance) throw Error('Distributed front lacks native objective geometry');
    const rank = peers.findIndex(x => x.id === record.id), fraction = peers.length > 1 ? rank / (peers.length - 1) - 0.5 : 0;
    const towardSpawn = Math.atan2(record.spawn.position[2] - objective.position[2], record.spawn.position[0] - objective.position[0]);
    const angle = towardSpawn + fraction * allocation.cellArcRadians;
    const offset = objective.radius * allocation.cellRingScale;
    return { position: [objective.position[0] + Math.cos(angle) * offset, objective.position[1], objective.position[2] + Math.sin(angle) * offset],
      radius: allocation.cellRadiusMeters, halfHeight: objective.halfHeight, type: 'Cylinder', anchor: objectiveId,
      provenance: { ...objective.provenance, basis: 'Authored bounded subvolume of the native capture cylinder; Y is the native volume center, not a sampled ground elevation.', parentPosition: objective.position, parentRadius: objective.radius } };
  };
  if (policy.sideObjectives && (!side.A || !side.C)) throw new Error('Standard/pressure require proven native A/C anchors');
  const groups = [];
  for (const team of [1, 2]) {
    const members = records.filter(x => x.team === team);
    const sizes = [5, 5, members.length - 10];
    if (![4, 5, 6].includes(sizes[2])) throw new Error('Tactical team must contain fourteen to sixteen main tanks');
    let offset = 0;
    for (let g = 0; g < 3; g++) {
      const role = registry.groupRoles[g], id = `team${team}_${role}`, assigned = members.slice(offset, offset + sizes[g]);
      offset += sizes[g];
      groups.push({ id, team, role, members: assigned.map(x => x.id), releaseSeconds: distributed ? 0 : policy.releaseSeconds[g], regroupLossThreshold: policy.regroupLossThreshold,
        regroupEnabled: policy.regroupEnabled, regroupSeconds: policy.regroupSeconds, recaptureHoldSeconds: policy.recaptureHoldSeconds, recaptureEligible: distributed ? assigned.some(x => x.supportToB) : g > 0 });
      assigned.forEach((record, index) => {
        if (distributed) {
          const peers = records.filter(x => x.team === team && x.homeObjective === record.homeObjective);
          const checkpoint = cell(record, record.homeObjective, peers);
          const supportPeers = records.filter(x => x.team === team && x.supportToB);
          Object.assign(record, { groupId: id, role,
            unitStaggerSeconds: allocation.launchDelaysSeconds[stableIndex(`${difficulty}:${record.id}`) % allocation.launchDelaysSeconds.length],
            pauseSeconds: policy.pauseSeconds[(index + team - 1) % policy.pauseSeconds.length], checkpoints: [checkpoint],
            routeIntent: [record.homeObjective], finalLeg: 0,
            ...(record.supportToB ? { supportRegion: cell(record, 'B', supportPeers) } : {}),
            commandOwner: 'tactical_tick / per-unit FSM', routeMode: registry.routeMode });
          return;
        }
        const checkpoints = [{ position: record.spawn.position, radius: 35, anchor: record.spawn.id, provenance: record.spawn.provenance }];
        if (g > 0 && policy.sideObjectives) {
          const columnOne = /Spawn01_/.test(record.spawn.id);
          const sideId = team === 1 ? (columnOne ? 'A' : 'C') : (columnOne ? 'C' : 'A');
          const objective = side[sideId];
          if (!objective.provenance || objective.position.some(v => !Number.isFinite(v))) throw new Error('Unproven tactical anchor');
          checkpoints.push({ position: objective.position, radius: Math.min(35, objective.radius), anchor: sideId, provenance: objective.provenance });
        }
        checkpoints.push({ position: scene.objective.position, radius: Math.min(45, scene.objective.radius - 5), anchor: 'B', provenance: scene.objective.provenance });
        Object.assign(record, { groupId: id, role, unitStaggerSeconds: index * policy.unitStaggerSeconds, pauseSeconds: policy.pauseSeconds[(index + team - 1) % policy.pauseSeconds.length], checkpoints,
          routeIntent: checkpoints.map(x => x.anchor), finalLeg: checkpoints.length - 1, commandOwner: 'tactical_tick / per-unit FSM' });
      });
    }
  }
  return { policy, groups, returnToObjectiveSeconds: registry.returnToObjectiveSeconds, distributed, policyMetadata: { ...registry, profiles: undefined, profile: policy, difficulty, phaseCodes: UNIT_PHASE, groupStateCodes: GROUP_STATE } };
}

export function compileTactics(plan, records, enemyIdsByTeam) {
  const triggers = [], variables = [i('ai_clock', 0)], sample = [], tick = [inc('ai_clock')];
  const add = (name, conditions, actions, elseActions = []) => { triggers.push(trigger(name, conditions, actions, elseActions)); return call(name); };
  for (const group of plan.groups) {
    const g = group.id, members = records.filter(x => x.groupId === g), state = `${g}_state`;
    for (const [suffix, initial] of [['state', 0], ['losses', 0], ['regroup_used', 0], ['regroup_elapsed', 0], ['recapture_used', 0]]) variables.push(i(`${g}_${suffix}`, initial));
    tick.push(a('getUnitsCount', [...members.map(x => t('target', x.id)), t('target_type', 'isKilled'), t('var', `${g}_losses`)]));
    // Resume is evaluated before starting a new regroup. The start tick does not consume pause time.
    tick.push(add(`${g}_regroup_clock`, [cmp(state, 2)], [inc(`${g}_regroup_elapsed`)]));
    tick.push(add(`${g}_resume`, [cmp(state, 2), cmp(`${g}_regroup_elapsed`, group.regroupSeconds - 1, 'more')], [set(state, 1)]));
    if (group.regroupEnabled) {
      const suspended = members.map(record => add(`${record.id}_suspend`, [cmp(`${record.id}_phase`, 0, 'more'), cmp(`${record.id}_dead`, 0)], [stop(record.id), set(`${record.id}_command`, 0)]));
      tick.push(add(`${g}_regroup`, [cmp(state, 1), cmp(`${g}_regroup_used`, 0), cmp(`${g}_losses`, group.regroupLossThreshold - 1, 'more')], [set(state, 2), set(`${g}_regroup_used`, 1), set(`${g}_regroup_elapsed`, 0), ...suspended]));
    }
    const enemyLetter = group.team === 1 ? 'b' : 'a';
    if (group.recaptureEligible) {
      const retask = members.filter(record => !plan.distributed || record.supportToB).map(record => add(`${record.id}_retask_b`,
        plan.distributed ? [cmp(`${record.id}_alive`, 0, 'more')] : [cmp(`${record.id}_phase`, 3, 'less'), cmp(`${record.id}_dead`, 0)],
        [...(record.targetVariable ? [a('varSetString', [t('var', record.targetVariable), t('value', record.supportAreaId)])] : []), set(`${record.id}_leg`, record.finalLeg), set(`${record.id}_phase`, 1), set(`${record.id}_command`, 0),
          ...(plan.distributed ? [set(`${record.id}_outside_b_elapsed`, 0)] : [])]));
      tick.push(add(`${g}_retake`, [cmp(state, 2, 'less'), cmp(`${g}_recapture_used`, 0), cmp(`hold_${enemyLetter}`, group.recaptureHoldSeconds - 1, 'more')],
        [set(state, 1), set(`${g}_recapture_used`, 1), ...retask]));
    }
    tick.push(add(`${g}_release`, [cmp(state, 0), cmp('ai_clock', group.releaseSeconds - 1, 'more')], [set(state, 1)]));
    for (const record of members) {
      const u = record.id, phase = `${u}_phase`, leg = `${u}_leg`, command = `${u}_command`;
      if (record.targetVariable) variables.push(t(record.targetVariable, record.homeAreaId));
      const goal = record.targetVariable ? `@${record.targetVariable}` : 'objective_b';
      for (const [suffix, initial] of [['phase', 0], ['leg', 0], ['command', 0], ['launch_elapsed', 0], ['pause_elapsed', 0], ['dead', 0], ['alive', 0], ['inside_b', 0], ['outside_b_elapsed', 0]]) variables.push(i(`${u}_${suffix}`, initial));
      const active = [cmp(state, 1), cmp(`${u}_dead`, 0), cmp(`${u}_alive`, 0, 'more')];
      // Snapshot and normalize before ANY group/unit decisions. A confirmed live
      // replacement must not inherit a historical killed count as its dead flag.
      sample.push(
        a('getUnitsCount', [t('target', u), t('target_type', 'isKilled'), t('var', `${u}_dead`)]),
        a('getUnitsCount', [t('target', u), t('target_type', 'isAlive'), t('var', `${u}_alive`)]),
        add(`${u}_normalize_alive`, [cmp(`${u}_alive`, 0, 'more')], [set(`${u}_dead`, 0)]),
      );
      tick.push(add(`${u}_launch_clock`, [...active, cmp(phase, 0)], [inc(`${u}_launch_elapsed`)]));
      tick.push(add(`${u}_launch`, [...active, cmp(phase, 0), cmp(`${u}_launch_elapsed`, record.unitStaggerSeconds, 'more')], [set(phase, 1), set(command, 0)]));
      tick.push(add(`${u}_dwell_clock`, [...active, cmp(phase, 2)], [inc(`${u}_pause_elapsed`)]));
      tick.push(add(`${u}_scan_b`, [...active, cmp(phase, 3), a('unitWhenInArea', [t('math', '2D'), t('object_type', 'isAlive'), t('check_objects', 'any'), t('object', u), t('target', goal)])], [set(`${u}_inside_b`, 1)], [set(`${u}_inside_b`, 0)]));
      tick.push(add(`${u}_outside_b_clock`, [...active, cmp(phase, 3), cmp(`${u}_inside_b`, 0)], [inc(`${u}_outside_b_elapsed`)], [set(`${u}_outside_b_elapsed`, 0)]));
      tick.push(add(`${u}_return_b`, [...active, cmp(phase, 3), cmp(`${u}_outside_b_elapsed`, plan.returnToObjectiveSeconds - 1, 'more')], [set(leg, record.finalLeg), set(phase, 1), set(command, 0), set(`${u}_outside_b_elapsed`, 0)]));
      for (let step = 0; step <= record.finalLeg; step++) {
        const area = record.targetVariable ? goal : `${u}_checkpoint_${step}`;
        tick.push(add(`${u}_arrive_${step}`, [...active, cmp(phase, 1), cmp(leg, step), a('unitWhenInArea', [t('math', '2D'), t('object_type', 'isAlive'), t('check_objects', 'any'), t('object', u), t('target', area)])],
          [stop(u), set(phase, step === record.finalLeg ? 3 : 2), set(command, 0), set(`${u}_pause_elapsed`, 0)]));
        if (step < record.finalLeg) tick.push(add(`${u}_continue_${step}`, [...active, cmp(phase, 2), cmp(leg, step), cmp(`${u}_pause_elapsed`, record.pauseSeconds - 1, 'more')], [set(leg, step + 1), set(phase, 1), set(command, 0)]));
        tick.push(add(`${u}_move_${step}`, [...active, cmp(phase, 1), cmp(leg, step), cmp(command, 0)], [...move(u, area), set(command, 1)]));
      }
      const attack = () => a('unitAttackTarget', [yes('playerAttracted', false), t('object', u), ...enemyIdsByTeam[group.team].map(id => t('target', id)), t('attack_type', 'fire_at_will'), t('weaponType', 'all')]);
      tick.push(add(`${u}_pause_engage`, [...active, cmp(phase, 2), cmp(command, 0)], [attack(), set(command, 1)]));
      tick.push(add(`${u}_engage`, [...active, cmp(phase, 3), cmp(command, 0)], [attack(), set(command, 1)]));
    }
  }
  triggers.push(b('tactical_tick', [yes('is_enabled', true), t('comments', 'Single command owner. Reads last available public B hold counters; no enemy-coordinate sensing.'),
    b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', true)]), b('events', [b('periodicEvent', [r('time', 1)])]), b('conditions'), b('actions', [...sample, ...tick]), b('else_actions')]));
  return { triggers, variables, initialize: records.map(x => stop(x.id)), metadata: { groups: plan.groups, policy: plan.policyMetadata,
    routes: records.map(x => ({ unit: x.id, group: x.groupId, anchors: x.routeIntent, checkpoints: x.checkpoints })),
    commandOwner: 'tactical_tick', objectiveRetention: { consecutiveOutsideTicks: plan.returnToObjectiveSeconds, region: plan.distributed ? 'Per-unit current goal region, including retained A/C fronts; active and alive only.' : 'public objective_b area checked per unit; active and alive only' },
    runtimeLimits: ['A region condition checks the named unit, never group cohesion.', 'Visibility settings and named attack target lists do not prove engine fog-of-war behavior.', 'Navmesh movement, firing, target selection, and scheduling require game-client acceptance.'], recaptureTiming: 'Uses last available public exclusive-B counter; objective and tactical ticks may differ by one engine tick.',
    regroupSemantics: 'Once per group, no reserve units; stopped units retain phase/leg and resume same target unless explicit later retake retasks B.', gameRuntime: 'Not tested; state simulation is not navmesh or combat validation.' } };
}
