import policy from '../../../data/cas-ai-respawns.json' with { type: 'json' };
import { block as b, text as t, int as i, real as r, bool as yes, vector, matrix } from './training-blk.implementation.mjs';

const action = (name, fields = []) => b(name, fields);
const set = (name, value) => action('varSetInt', [t('var', name), i('value', value)]);
const increment = name => action('varModify', [t('var', name), t('operator', 'add'), r('value', 1)]);
const compare = (name, value, operator = 'equal') => action('varCompareInt', [t('var_value', name), i('value', value), t('comparasion_func', operator)]);
const call = name => action('triggerActivate', [t('target', name), t('activate_type', 'checkConidtions'), yes('check_trigger_status', false), t('after_activation', 'disable')]);
const resetFields = ['phase', 'leg', 'command', 'launch_elapsed', 'pause_elapsed', 'dead', 'inside_b', 'outside_b_elapsed'];
const callback = (name, conditions, actions) => b(name, [yes('is_enabled', false),
  b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', false)]),
  b('events', [b('periodicEvent', [r('time', 1)])]), b('conditions', conditions), b('actions', actions), b('else_actions')]);

/**
 * Compiles a finite same-slot replacement policy. This creates areas/logic only,
 * never additional units. The optional policy argument supports deliberate
 * caller configuration and contract tests; defaults live in the data file.
 *
 * Native field evidence: unitRespawn to an area in official Wiki 737;
 * getUnitsCount(isAlive/isKilled), disabled callbacks with triggerActivate /
 * checkConidtions / check_trigger_status=false / after_activation=disable in
 * the fixed native pve_logic_template and players_counter_template sources.
 * This is source-backed construction, not game-client acceptance evidence.
 */
export function compileAiRespawns(groundUnits, defenseUnits, options = policy) {
  const p = { ...options };
  if (p.schemaVersion !== 1 || p.clockSeconds !== 1 ||
      !Number.isSafeInteger(p.extraRespawnsPerSlot) || p.extraRespawnsPerSlot < 0 ||
      !Number.isSafeInteger(p.tankWaitSeconds) || p.tankWaitSeconds < 1 ||
      !Number.isSafeInteger(p.defenseWaitSeconds) || p.defenseWaitSeconds < 1 ||
      !Number.isFinite(p.spawnRadiusMeters) || p.spawnRadiusMeters <= 0 ||
      !Number.isFinite(p.nativeRespawnDelaySeconds) || p.nativeRespawnDelaySeconds < 0) throw Error('Invalid finite AI respawn policy');
  if (!Array.isArray(groundUnits) || !Array.isArray(defenseUnits)) throw Error('AI slot arrays required');
  const slots = [...groundUnits.map(unit => ({ ...unit, kind: 'tank' })), ...defenseUnits.map(unit => ({ ...unit, kind: 'defense' }))];
  const ids = new Set();
  for (const unit of slots) {
    const spawn = unit.spawn;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(unit.id ?? '') || ids.has(unit.id) || ![1, 2].includes(unit.team) ||
        !spawn?.provenance || !Array.isArray(spawn.position) || spawn.position.length !== 3 ||
        !spawn.position.every(Number.isFinite) || !Number.isFinite(spawn.headingDeg)) throw Error('AI respawn needs unique units and proven native rear spawn XYZ/heading');
    ids.add(unit.id);
  }
  for (const team of [1, 2]) if (slots.filter(unit => unit.team === team).length !== 16) throw Error('Each AI team must have exactly sixteen existing slots including air defense');

  const areas = [], variables = [], triggers = [], tick = [], exhaustedVarsByTeam = {};
  const externalResetVariables = {};
  for (const team of [1, 2]) {
    const name = `ai_respawn_team${team}_exhausted`;
    exhaustedVarsByTeam[team] = name;
    variables.push(i(name, 0));
    tick.push(set(name, 0));
  }
  // Snapshot counts for every slot before changing any pending state.
  for (const unit of slots) {
    const prefix = `ai_respawn_${unit.id}`;
    for (const suffix of ['dead', 'alive', 'used', 'waiting', 'elapsed', 'pending']) variables.push(i(`${prefix}_${suffix}`, 0));
    for (const [type, suffix] of [['isKilled', 'dead'], ['isAlive', 'alive']]) tick.push(action('getUnitsCount', [t('target', unit.id), t('target_type', type), t('var', `${prefix}_${suffix}`)]));
  }
  const add = (name, conditions, actions) => { triggers.push(callback(name, conditions, actions)); tick.push(call(name)); };
  for (const unit of slots) {
    const prefix = `ai_respawn_${unit.id}`, dead = `${prefix}_dead`, alive = `${prefix}_alive`, used = `${prefix}_used`;
    const waiting = `${prefix}_waiting`, elapsed = `${prefix}_elapsed`, pending = `${prefix}_pending`;
    const area = `${prefix}_rear`, wait = unit.kind === 'tank' ? p.tankWaitSeconds : p.defenseWaitSeconds;
    areas.push(b(area, [t('type', 'Sphere'), matrix(unit.spawn.position, unit.spawn.headingDeg, [p.spawnRadiusMeters, p.spawnRadiusMeters, p.spawnRadiusMeters]), i('objLayer', 0), b('props')]));
    externalResetVariables[unit.id] = unit.kind === 'tank' ? resetFields.map(field => `${unit.id}_${field}`) : [];

    // Completion requires an observed live replacement, not the respawn command.
    // No movement, attack, healing, ammunition, or group-state commands here.
    add(`${prefix}_confirm`, [compare(pending, 1), compare(alive, 0, 'more')], [
      set(pending, 0), set(waiting, 0), set(elapsed, 0),
      ...externalResetVariables[unit.id].map(name => set(name, 0)),
    ]);
    add(`${prefix}_cancel_alive_wait`, [compare(alive, 0, 'more')], [set(waiting, 0), set(elapsed, 0)]);
    add(`${prefix}_cancel_non_dead_wait`, [compare(dead, 0)], [set(waiting, 0), set(elapsed, 0)]);
    const deadIdle = [compare(dead, 0, 'more'), compare(alive, 0), compare(pending, 0)];
    const budget = compare(used, p.extraRespawnsPerSlot, 'less');
    // Clock runs before begin_wait: the first death observation starts at zero,
    // then a full 45/90 subsequent one-second ticks must pass before issuing.
    add(`${prefix}_clock`, [...deadIdle, budget, compare(waiting, 1)], [increment(elapsed)]);
    add(`${prefix}_begin_wait`, [...deadIdle, budget, compare(waiting, 0)], [set(waiting, 1), set(elapsed, 0)]);
    add(`${prefix}_issue`, [...deadIdle, budget, compare(waiting, 1), compare(elapsed, wait - 1, 'more')], [
      // Reserve the finite life and latch pending before issuing async respawn.
      increment(used), set(pending, 1), set(waiting, 0), set(elapsed, 0),
      action('unitRespawn', [t('object', unit.id), t('target', area), r('delay', p.nativeRespawnDelaySeconds), vector('offset', [0, 0, 0]), yes('resetFormation', true)]),
    ]);
    // Pending last lives must NOT count as exhausted before birth confirmation.
    add(`${prefix}_count_exhausted`, [...deadIdle, compare(used, p.extraRespawnsPerSlot - 1, 'more')], [increment(exhaustedVarsByTeam[unit.team])]);
  }
  triggers.push(b('ai_respawn_tick', [yes('is_enabled', true),
    b('props', [t('actionsType', 'PERFORM_ONE_BY_ONE'), t('conditionsType', 'ALL'), yes('enableAfterComplete', true)]),
    b('events', [b('periodicEvent', [r('time', p.clockSeconds)])]), b('conditions'), b('actions', tick), b('else_actions')]));

  return { areas, variables, triggers, exhaustedVarsByTeam, metadata: {
    schemaVersion: 1, policy: p, perTeamSlots: { 1: 16, 2: 16 }, maxAliveGroundPerTeam: 16,
    sources: [
      { url: 'https://wiki.warthunder.com/737', fields: 'unitRespawn object and area target; manual player-spawn example, not proof of this AI policy' },
      { url: 'https://github.com/gszabi99/War-Thunder-Datamine/blob/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/mis.vromfs.bin_u/gamedata/missions/pve_missions/tank_pve/templates/pve_logic_template.blkx',
        sha256: 'ed52e7bf09813cc1e9895f146b68d1c95298ae68d6e6e1e24e863079caf677f5', fields: 'getUnitsCount isAlive/isKilled; unitRespawn object/target/delay/offset/resetFormation' },
      { url: 'https://github.com/gszabi99/War-Thunder-Datamine/blob/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/mis.vromfs.bin_u/gamedata/missions/templates/players_counter_template.blkx',
        sha256: 'f247ac97d193e29b947a26e63fcde88a5324616f08081d0faf51ce8f98bc71db', fields: 'triggerActivate checkConidtions, check_trigger_status false, after_activation disable; disabled callbacks' },
    ],
    slots: slots.map(unit => ({ id: unit.id, team: unit.team, kind: unit.kind, area: `ai_respawn_${unit.id}_rear`, position: unit.spawn.position,
      headingDeg: unit.spawn.headingDeg, provenance: unit.spawn.provenance, waitSeconds: unit.kind === 'tank' ? p.tankWaitSeconds : p.defenseWaitSeconds,
      extraRespawns: p.extraRespawnsPerSlot })),
    externalResetVariables, exhaustedVarsByTeam,
    timing: 'First death observation starts the wait; full subsequent one-second samples count toward 45/90 seconds. Native spawn remains asynchronous.',
    integration: [
      'Append returned areas/variables/triggers once; units remain the existing same-name 16 slots per team.',
      'Existing tank FSM must declare the listed externalResetVariables. Confirmation resets only that unit, never its group state.',
      'Replace full-army-eliminated killed-count conditions with exhaustedVarsByTeam[team] equal to 16. A temporary all-dead army with remaining/pending lives is not eliminated.',
      'Keep the existing tactical dispatcher as movement/attack command owner. Respawn logic issues only unitRespawn and variable writes.',
      'Separate periodic trigger ordering is not engine-verified; the tactical FSM may observe recovery/reset one engine tick later.',
      'Do not reset used/pending on ordinary tactical regroup/retake; only restarting the mission replenishes the finite budget.',
    ],
    limitations: [
      'Static/source and interpreter checks only; no game-client respawn, orientation, ammunition, or navmesh validation.',
      'Small areas preserve recorded native XYZ and heading; their scale is a design radius, not the original zone volume or decoded replay Y.',
      'A pending spawn that the engine never completes intentionally stays pending; no automatic duplicate request or invented timeout retry.',
      'Native same-slot respawn is expected to reset that slot state. No extra entity is created by this generator, but engine behavior still needs client confirmation.',
    ],
  } };
}
