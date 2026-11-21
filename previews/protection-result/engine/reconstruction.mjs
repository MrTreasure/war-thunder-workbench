import config from "../../../data/protection-reconstruction.json" with { type: "json" };
import { defaultVelocityTable, interpolateTable } from "../ballistics.mjs";
import { energyHitPower, restrainHitPower } from "../hit-power.mjs";
import { calculatePartHealthReduction } from "./part-health.mjs";
import { fragmentDirections, fragmentSources } from "../fragment-preview.mjs";
import { traceContacts, contactIntervals } from "../geometry.mjs";
import { calculatePlateResistance, calculateSolidResistance } from "../armor.mjs";

// Deliberately distinct from native parity: all bridging assumptions live in the
// versioned JSON profile and are returned to the UI alongside each result.
export function createReconstruction(data, nodes) {
  const eligible = (config.vehicleIds ?? [config.vehicleId]).includes(data.vehicleId);
  const velocities = new Map();
  let epoch = 0;
  const fresh = () => ({ shots: 0, seed: config.rules.initialSeed, destroyed: false, reason: null,
    parts: Object.fromEntries(Object.entries(data.parts).filter(([, p]) => p.baseHp > 0)
      .map(([id, p]) => [id, { healthUnits: 65535, maxHp: p.baseHp, fire: false }])) });
  let current = fresh();
  function snapshot(state = current) {
    const parts = Object.fromEntries(Object.entries(state.parts).map(([id, p]) => [id, {
      ...p, hp: p.maxHp * p.healthUnits / 65535, fraction: p.healthUnits / 65535,
      status: p.healthUnits === 0 ? (data.parts[id].group === "crew" ? "incapacitated" : "destroyed")
        : p.healthUnits < 65535 ? "damaged" : "intact",
    }]));
    const alive = Object.entries(parts).filter(([id, p]) => data.parts[id].group === "crew" && p.healthUnits > 0).length;
    const dead = id => parts[id]?.healthUnits === 0;
    return { ...state, parts, crewAlive: alive,
      mobility: !state.destroyed && !dead("engine_dm") && !dead("transmission_dm"),
      firepower: !state.destroyed && !dead("cannon_breech_dm"),
      basis: config.basis, model: config.name, differences: [...config.differences] };
  }
  function reset() { epoch++; current = fresh(); return snapshot(); }
  async function fire(result, shell, { cancelled = () => false, pause = () => new Promise(r => setTimeout(r, 0)) } = {}) {
    if (!eligible || !config.ammoIds.includes(shell.id)) throw Error("Unsupported reconstruction profile");
    const token = epoch, before = current;
    if (before.destroyed) return { ...result, damage: { ...snapshot(), changes: [], blocked: true } };
    if (result.analysis.status === "unsupported")
      return { ...result, damage: { ...snapshot(), changes: [], incomplete: true } };
    const state = structuredClone(before), changes = new Map();
    // Yield before doing/committing work so reset and cancellation can invalidate
    // even a cheap shot. Also avoids timing-dependent reset behavior.
    await pause();
    if (cancelled() || token !== epoch || current !== before) return null;
    const random = () => {
      let s = state.seed; s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      state.seed = s >>> 0; return state.seed / 4294967296;
    };
    function damage(id, value, mechanism) {
      const part = data.parts[id], health = state.parts[id];
      if (!health || health.healthUnits === 0 || !(value > 0)) return;
      const previous = health.healthUnits;
      const applied = Math.fround(value * (part.group === "crew" ? config.rules.crewDamageMultiplier : 1));
      health.healthUnits = calculatePartHealthReduction({ ...health, damage: applied }).healthUnits;
      const record = changes.get(id) ?? { id, before: previous, after: previous, hpLost: 0, mechanisms: [] };
      record.after = health.healthUnits;
      record.hpLost += (previous - health.healthUnits) * health.maxHp / 65535;
      if (!record.mechanisms.includes(mechanism)) record.mechanisms.push(mechanism);
      changes.set(id, record);
      if (!health.healthUnits && part.group === "ammo" && random() < config.rules.ammoDetonationChance) {
        state.destroyed = true; state.reason = "ammo-detonation";
      }
    }
    state.shots++;
    if (!velocities.has(shell.id)) velocities.set(shell.id, defaultVelocityTable(shell));
    const speed = interpolateTable(velocities.get(shell.id), result.request.distanceM);
    const power = energyHitPower({ mass: shell.mass, speed, table: config.energyTable });
    const analysis = structuredClone(result.analysis);
    let ricochet = false;
    for (const [index, layer] of analysis.layers.entries()) {
      if (random() < layer.ricochetProbability) {
        ricochet = true; layer.penetrated = false; layer.ricochet = true;
        analysis.layers.length = index + 1; analysis.status = "ricochet";
      }
      const residual = Math.max(0, Math.min(1, layer.available / Math.max(analysis.initial, 1e-6)));
      for (const { node } of layer.members) {
        const response = data.parts[node].damageResponse;
        const typed = Math.fround(power * residual * response.kineticMultiplier);
        const amount = ricochet ? Math.fround(power * residual * response.ricochetDamage)
          : restrainHitPower({ power: typed, available: layer.available, effective: layer.required,
            threshold: config.rules.stoppedThreshold, restrain: response.restrainDamage });
        damage(node, amount, "primary");
      }
      if (ricochet) break;
    }
    const rays = [], contacts = new Set();
    let slice = performance.now();
    const sections = shell.fragmentPreview?.sections ?? [];
    const candidates = fragmentSources(analysis, data.parts).slice(0, config.rules.maxFragmentSources);
    for (const source of candidates) {
      const direction = result.request.ray.direction;
      const axis = direction.map(v => v / Math.hypot(...direction));
      const origin = source.point.map((v, i) => v + axis[i] * 0.0002);
      for (const ray of fragmentDirections(sections, direction)) {
        if (cancelled() || token !== epoch || current !== before) return null;
        const spec = sections[ray.section].shatter;
        let penetration = spec.penetration[0];
        let end = origin.map((v, i) => v + ray.direction[i] * ray.range);
        const visited = new Set();
        for (const interval of contactIntervals(traceContacts(nodes, origin, ray.direction))) {
          const contact = interval.entry ?? interval.exit;
          if (!contact || contact.distance > ray.range || contact.distance < 1e-5 || interval.node === source.node || visited.has(interval.node)) continue;
          visited.add(interval.node);
          const part = data.parts[interval.node];
          if (!part) { end = contact.point; break; }
          const cosine = Math.abs(contact.normal.reduce((sum, v, i) => sum + v * ray.direction[i], 0));
          const parameters = { ...part.kinetic, normalCosine: Math.min(1, cosine), integrity: 1, angleMultiplierMax: data.rules.maxArmorEffectiveScale };
          const solid = part.contactMode === "solid" && !parameters.ignoreSolidDimension;
          if (solid && interval.traversedMetres === null) { end = contact.point; break; }
          const resistance = solid ? calculateSolidResistance({ ...parameters, traversedMetres: interval.traversedMetres, nominalFloorScale: 0 })
            : calculatePlateResistance(parameters);
          const required = resistance.effectiveEquivalent;
          const t = Math.min(1, contact.distance / ray.range);
          const rangePen = spec.penetration[0] + (spec.penetration[1] - spec.penetration[0]) * t;
          const available = Math.min(penetration, rangePen);
          const raw = (spec.damage[0] + (spec.damage[1] - spec.damage[0]) * t) * part.damageResponse.secondaryShatterMultiplier;
          damage(interval.node, restrainHitPower({ power: raw, available, effective: required,
            threshold: config.rules.stoppedThreshold, restrain: part.damageResponse.restrainDamage }), "fragment");
          if (part.internal) contacts.add(interval.node);
          penetration = Math.max(0, available - required);
          if (penetration <= config.rules.fragmentMinPower) { end = contact.point; break; }
        }
        rays.push({ section: ray.section, start: origin, end });
        if (performance.now() - slice > 6) { await pause(); slice = performance.now(); }
      }
    }
    if (cancelled() || token !== epoch || current !== before) return null;
    const alive = Object.entries(state.parts).filter(([id, p]) => data.parts[id].group === "crew" && p.healthUnits > 0).length;
    if (alive < config.rules.minimumCrew) { state.destroyed = true; state.reason ??= "crew-loss"; }
    current = state;
    return { ...result, analysis, damage: { ...snapshot(), changes: [...changes.values()], speed, basePower: power, ricochet },
      fragments: { kind: "reconstructed-damage", nativeDamageVerified: false, rays, contacts: [...contacts], candidates: [], source: candidates[0] ?? null } };
  }
  return { fire, reset, snapshot };
}
