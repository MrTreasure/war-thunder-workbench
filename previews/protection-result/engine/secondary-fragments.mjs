import { interpolateTable } from "../ballistics.mjs";
import { fragmentSources } from "../fragment-preview.mjs";
import { traceContacts, contactIntervals } from "../geometry.mjs";
import { calculatePlateResistance, calculateSolidResistance } from "../armor.mjs";
import { restrainHitPower } from "../hit-power.mjs";

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const unit = value => value.map(n => n / Math.hypot(...value));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (curve, value) => curve?.length ? interpolateTable(curve, Math.max(0, value)) : null;

export function fragmentSourceScales(model, layer, caliberMm) {
  const remaining = Math.max(0, layer.remaining);
  const normalThickness = layer.resistance?.nominalThickness;
  const ratio = normalThickness > 0 ? caliberMm / normalThickness : null;
  const thicknessScale = ratio === null ? null : scale(model.caliberThickness, ratio);
  const curves = model.remainingPenetration;
  const count = scale(curves?.count, remaining), penetration = scale(curves?.penetration, remaining), damage = scale(curves?.damage, remaining);
  if ([count, penetration, damage, thicknessScale].some(value => value === null || !Number.isFinite(value))) return null;
  return { count: count * thicknessScale, penetration, damage };
}

// Seeded, bounded cone sampling. The configuration is original data; sampling,
// layer scheduling and material/health bridging remain a local reconstruction.
export async function propagateSecondaryFragments({ analysis, shell, data, nodes, direction, random, damage,
  cancelled, pause, budget, onProgress = () => {} }) {
  const model = shell.damageModel?.fragments;
  const result = { kind: "reconstructed-damage", nativeDamageVerified: false, rays: [], contacts: [],
    sources: [], source: null, candidates: fragmentSources(analysis, data.parts), incomplete: false, missing: [], truncated: false };
  if (!model?.sections?.length) return { ...result, incomplete: true, missing: ["secondary-shatter-preset"] };
  const axis = unit(direction), side = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, axis);
  const touched = new Set();
  let slice = performance.now(), attempted = 0;
  const missing = new Set();
  for (const candidate of result.candidates) {
    const layer = analysis.layers[candidate.index];
    const scales = fragmentSourceScales(model, layer, shell.damageCaliber * 1000);
    if (!scales) { missing.add("shatter-scaling-curves"); continue; }
    const origin = candidate.point.map((v, i) => v + axis[i] * 0.0002);
    const normal = layer.exitContact?.normal;
    const outward = normal ? unit(normal).map(v => v * (dot(normal, axis) < 0 ? -1 : 1)) : axis;
    const source = { ...candidate, point: origin, scales };
    result.sources.push(source); result.source ??= source;
    for (const [section, { angles, shatter: spec }] of model.sections.entries()) {
      const expected = spec.count * scales.count;
      if (!Number.isFinite(expected) || expected < 0) { missing.add("invalid-shatter-count"); continue; }
      const count = Math.floor(expected) + (random() < expected % 1 ? 1 : 0);
      const lo = Math.cos(angles[0] * Math.PI / 180), hi = Math.cos(angles[1] * Math.PI / 180);
      for (let i = 0; i < count; i++) {
        if (cancelled()) return null;
        if (attempted++ >= budget) { result.truncated = true; break; }
        let rayDirection = null;
        for (let retry = 0; retry < 4; retry++) {
          const cosine = lo + (hi - lo) * random(), sine = Math.sqrt(Math.max(0, 1 - cosine * cosine)), phi = random() * 2 * Math.PI;
          const sample = axis.map((v, j) => v * cosine + sine * (side[j] * Math.cos(phi) + up[j] * Math.sin(phi)));
          const minimum = Math.sin((model.minShatterAngle ?? 0) * Math.PI / 180);
          if (dot(sample, outward) >= minimum) { rayDirection = sample; break; }
        }
        if (!rayDirection) continue;
        let penetrationLoss = 0, end = origin.map((v, j) => v + rayDirection[j] * spec.distance);
        const visited = new Set(), contacts = [];
        for (const interval of contactIntervals(traceContacts(nodes, origin, rayDirection))) {
          const contact = interval.entry ?? interval.exit;
          if (!contact || contact.distance > spec.distance || contact.distance < 1e-5 || visited.has(interval.node)) continue;
          visited.add(interval.node);
          const part = data.parts[interval.node], material = part?.secondaryShatter;
          if (!part || !material) { end = contact.point; missing.add("secondary-shatter-materials"); break; }
          const cosine = Math.min(1, Math.abs(dot(contact.normal, rayDirection)));
          const parameters = { ...material, normalCosine: cosine, integrity: 1, angleMultiplierMax: data.rules.maxArmorEffectiveScale };
          const solid = part.contactMode === "solid" && !material.ignoreSolidDimension;
          if (solid && interval.traversedMetres === null) { end = contact.point; missing.add("incomplete-fragment-solid"); break; }
          const resistance = solid ? calculateSolidResistance({ ...parameters, traversedMetres: interval.traversedMetres, nominalFloorScale: 0 }) : calculatePlateResistance(parameters);
          const required = solid ? resistance.effectiveEquivalent : Math.max(resistance.effectiveEquivalent, resistance.armorThrough);
          const t = Math.min(1, contact.distance / spec.distance);
          const available = Math.max(0, (spec.penetration[0] + (spec.penetration[1] - spec.penetration[0]) * t) * scales.penetration - penetrationLoss);
          const raw = (spec.damage[0] + (spec.damage[1] - spec.damage[0]) * t) * scales.damage;
          const response = part.damageResponse;
          if (!Number.isFinite(response?.secondaryShatterMultiplier)) { missing.add("secondary-shatter-damage-multiplier"); end = contact.point; break; }
          const amount = restrainHitPower({ power: raw * response.secondaryShatterMultiplier, available, effective: required,
            threshold: data.damageModel?.stoppedDamageThreshold ?? 0, restrain: response.restrainDamage });
          const details = { mechanism: "fragment", position: [...contact.point], distance: contact.distance,
            sourceIndex: candidate.index, rayIndex: result.rays.length, fireMultiplier: spec.onHitChanceMultFire ?? spec.fireChanceMultiplier ?? 1 };
          damage(interval.node, amount, details);
          contacts.push({ node: interval.node, point: [...contact.point], distance: contact.distance, penetrated: available >= required });
          if (part.internal) touched.add(interval.node);
          penetrationLoss += required;
          if (available < required || available - required <= 0.01) { end = contact.point; break; }
        }
        result.rays.push({ section, start: [...origin], end: [...end], contacts, node: contacts.at(-1)?.node ?? null, sourceIndex: candidate.index });
        if (performance.now() - slice > 6) { onProgress({ completed: attempted, total: budget }); await pause(); slice = performance.now(); }
      }
      if (result.truncated) break;
    }
    if (result.truncated) break;
  }
  result.contacts = [...touched]; result.missing = [...missing]; result.incomplete = missing.size > 0 || result.truncated;
  return cancelled() ? null : result;
}
