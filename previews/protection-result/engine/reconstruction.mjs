import config from "../../../data/protection-reconstruction.json" with { type: "json" };
import { defaultVelocityTable, interpolateTable, penetrationShift } from "../ballistics.mjs";
import { energyHitPower, restrainHitPower } from "../hit-power.mjs";
import { calculatePartHealthReduction } from "./part-health.mjs";
import { ammunitionSupport } from "./damage-support.mjs";
import { configuredDamageEffects } from "./configured-effects.mjs";
import { propagateSecondaryFragments } from "./secondary-fragments.mjs";
import { EngineError } from "./contract.mjs";

export function createReconstruction(data, nodes) {
  const velocities = new Map();
  let epoch = 0;
  const fresh = () => ({ shots: 0, seed: config.rules.initialSeed, effectSeed: config.rules.initialSeed,
    destroyed: false, reason: null,
    parts: Object.fromEntries(Object.entries(data.parts).filter(([, p]) => Number.isFinite(p.baseHp) && p.baseHp > 0)
      .map(([id, p]) => [id, { healthUnits: 65535, maxHp: p.baseHp, fire: false, exploded: false }])) });
  let current = fresh();
  function snapshot(state = current) {
    const parts = Object.fromEntries(Object.entries(state.parts).map(([id, p]) => [id, {
      ...p, hp: p.maxHp * p.healthUnits / 65535, fraction: p.healthUnits / 65535,
      status: p.healthUnits === 0 ? (data.parts[id].group === "crew" ? "incapacitated" : "destroyed")
        : p.healthUnits < 65535 ? "damaged" : "intact",
    }]));
    const crew = Object.entries(parts).filter(([id]) => data.parts[id].group === "crew");
    const alive = crew.filter(([, p]) => p.healthUnits > 0).length;
    const disabled = groups => Object.entries(parts).some(([id, p]) => groups.includes(data.parts[id].group) && p.healthUnits === 0);
    return { ...state, epoch, parts, crewAlive: alive, crewKnown: crew.length,
      mobility: !state.destroyed && !disabled(["power_block", "engine", "transmission"]),
      firepower: !state.destroyed && !disabled(["cannon_breech"]),
      basis: config.basis, model: config.name, differences: [...config.differences] };
  }
  function reset() { epoch++; current = fresh(); return snapshot(); }
  async function fire(result, shell, { cancelled = () => false, pause = () => new Promise(r => setTimeout(r, 0)), onProgress = () => {} } = {}) {
    const support = ammunitionSupport(data, shell);
    if (!support.damage.supported) throw new EngineError("UNSUPPORTED_DAMAGE", `损伤参数未就绪：${support.damage.missing.join("、")}`);
    const token = epoch, before = current, beforeParts = snapshot(before).parts;
    if (before.destroyed) return { ...result, damage: { ...snapshot(), beforeParts, changes: [], events: [], blocked: true } };
    if (result.analysis.status === "unsupported")
      return { ...result, damage: { ...snapshot(), beforeParts, changes: [], events: [], incomplete: true, missing: [result.analysis.reason], support } };
    const state = structuredClone(before), changes = new Map(), events = [], missing = new Set();
    const invalid = () => cancelled() || token !== epoch || current !== before;
    await pause();
    if (invalid()) return null;
    const random = () => {
      let s = state.seed; s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      state.seed = s >>> 0; return state.seed / 4294967296;
    };
    function damage(id, value, details) {
      const part = data.parts[id], health = state.parts[id];
      if (!health) { if (part?.internal) missing.add(`part-health:${id}`); return; }
      if (health.healthUnits === 0 || !(value > 0)) return;
      const previous = health.healthUnits;
      const applied = Math.fround(value * (part.group === "crew" ? config.rules.crewDamageMultiplier : 1));
      health.healthUnits = calculatePartHealthReduction({ ...health, damage: applied }).healthUnits;
      const record = changes.get(id) ?? { id, before: previous, after: previous, hpLost: 0, mechanisms: [] };
      record.after = health.healthUnits; record.hpLost += (previous - health.healthUnits) * health.maxHp / 65535;
      if (!record.mechanisms.includes(details.mechanism)) record.mechanisms.push(details.mechanism);
      changes.set(id, record);
      const event = { ...details, type: "part-damage", partId: id, before: previous, after: health.healthUnits, damage: applied };
      events.push(event);
      const effect = configuredDamageEffects({ configuration: part.damageEffects,
        type: details.mechanism === "fragment" ? "secondaryShatter" : shell.damageModel?.damageType ?? "generic",
        damage: applied, killed: health.healthUnits === 0, seed: state.effectSeed, fireMultiplier: details.fireMultiplier ?? 1,
        types: data.damageModel?.damageTypes });
      state.effectSeed = effect.seed;
      if (!effect.evaluated) missing.add(`damage-effects:${id}`);
      if (effect.fire && !health.fire) { health.fire = true; events.push({ ...event, type: "fire", source: effect.hitSource ?? effect.killSource }); }
      if ((effect.explosion || effect.fullExplosion) && !health.exploded) {
        health.exploded = true;
        const fatal = part.group === "ammo" ? part.ammoStorage?.fatalExplosion : false;
        if (part.group === "ammo" && typeof fatal !== "boolean") missing.add(`ammo-fatal-explosion:${id}`);
        events.push({ ...event, type: part.group === "ammo" ? "ammo-explosion" : "component-explosion", fatal: fatal ?? null,
          fullExplosion: effect.fullExplosion, source: effect.hitSource ?? effect.killSource });
        if (fatal === true) { state.destroyed = true; state.reason = "ammo-detonation"; }
      }
    }
    state.shots++;
    if (!velocities.has(shell.id)) velocities.set(shell.id, defaultVelocityTable(shell));
    const velocityTable = velocities.get(shell.id), distance = result.request.distanceM;
    const speed = interpolateTable(velocityTable, distance);
    const damageModel = shell.damageModel, energyTable = damageModel.energyTable;
    const massScale = damageModel?.subcaliberMassTable && damageModel.damageCaliber < damageModel.caliber
      ? interpolateTable(damageModel.subcaliberMassTable, damageModel.damageCaliber / damageModel.caliber) : 1;
    const effectiveMass = shell.mass * massScale, power = energyHitPower({ mass: effectiveMass, speed, table: energyTable });
    const analysis = structuredClone(result.analysis);
    let ricochet = false, reflection = null;
    for (const [index, layer] of analysis.layers.entries()) {
      const internal = layer.members.some(({ node }) => data.parts[node]?.internal);
      if (!internal && random() < layer.ricochetProbability) {
        ricochet = true; layer.penetrated = false; layer.ricochet = true;
        analysis.layers.length = index + 1; analysis.status = "ricochet";
        const axis = result.request.ray.direction.map(v => v / Math.hypot(...result.request.ray.direction));
        const normal = layer.contact?.normal;
        if (normal) {
          const n = normal.map(v => v / Math.hypot(...normal)), dot = axis.reduce((sum, v, j) => sum + v * n[j], 0);
          const direction = axis.map((v, j) => v - 2 * dot * n[j]);
          reflection = { start: [...layer.contact.point], direction, end: layer.contact.point.map((v, j) => v + direction[j] * 2), basis: "local-specular-reflection" };
        }
      }
      let residualSpeed = speed;
      if (Number.isFinite(layer.available) && Number.isFinite(analysis.initial) && layer.available < analysis.initial) {
        const shift = penetrationShift(shell.penetrationTable, layer.available, distance);
        const effectiveDistance = Math.max(distance, distance + shift);
        if (effectiveDistance > velocityTable.at(-1)[0]) { missing.add("residual-speed-outside-velocity-table"); residualSpeed = null; }
        else residualSpeed = Math.min(speed, interpolateTable(velocityTable, effectiveDistance));
      }
      layer.residualSpeedMps = residualSpeed;
      const layerPower = residualSpeed === null ? null : energyHitPower({ mass: effectiveMass, speed: residualSpeed, table: energyTable });
      for (const { node } of layer.members) {
        const response = data.parts[node]?.damageResponse;
        if (!response || layerPower === null) continue;
        const typed = Math.fround(layerPower * response.kineticMultiplier);
        const amount = ricochet ? Math.fround(layerPower * response.ricochetDamage)
          : restrainHitPower({ power: typed, available: layer.available, effective: layer.required,
            threshold: config.rules.stoppedThreshold, restrain: response.restrainDamage });
        damage(node, amount, { mechanism: "primary", layerIndex: index, position: layer.contact?.point ?? null, distance: layer.contact?.distance ?? 0 });
      }
      if (ricochet) break;
    }
    onProgress({ stage: "primary", completed: 1, total: 1 });
    let fragments = { kind: "reconstructed-damage", nativeDamageVerified: false, rays: [], contacts: [], sources: [], source: null, missing: support.fragments.missing, incomplete: !support.fragments.supported };
    if (support.fragments.supported) {
      fragments = await propagateSecondaryFragments({ analysis, shell, data, nodes, direction: result.request.ray.direction,
        random, damage, cancelled: invalid, pause, budget: config.rules.maxFragmentRays ?? 2048,
        onProgress: event => onProgress({ stage: "secondary-shatter", ...event }) });
      if (!fragments) return null;
    }
    if (invalid()) return null;
    const crewParts = Object.entries(data.parts).filter(([, p]) => p.group === "crew");
    const crewComplete = crewParts.length > 0 && crewParts.every(([id]) => !!state.parts[id]);
    const alive = crewParts.filter(([id]) => state.parts[id]?.healthUnits > 0).length;
    if (crewComplete && alive < Math.min(config.rules.minimumCrew, crewParts.length)) { state.destroyed = true; state.reason ??= "crew-loss"; }
    current = state;
    return { ...result, analysis, damage: { ...snapshot(), beforeParts, changes: [...changes.values()], events, speed,
      effectiveMass, basePower: power, ricochet, reflection, support, missing: [...missing],
      partial: missing.size > 0 || fragments.incomplete || support.damage.limitations.length > 1,
      fireEvaluated: support.effects.supported, energyBasis: "penetration-table-equivalent-range-local-bridge" }, fragments };
  }
  return { fire, reset, snapshot };
}
