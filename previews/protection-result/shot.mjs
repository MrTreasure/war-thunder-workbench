import { traceContacts, contactIntervals } from "./geometry.mjs";
import {
  calculatePlateResistance,
  calculateSolidResistance,
  applySlopeResistance,
} from "./armor.mjs";
import { shellPenetration, interpolateTable, penetrationShift } from "./ballistics.mjs";
import { evaluateSlopeTable } from "./slope.mjs";
const f = Math.fround;

// Computes the fresh, straight, non-ricocheting kinetic branch. Contact-mode
// authorization is explicit: the caller cannot silently infer it from a mesh.
export function analyzeKineticPath({ nodes, parts, shell, rules, distance, origin, direction }) {
  const initial = shellPenetration(shell, distance);
  if (initial === null) return { status: "unsupported", reason: "missing-penetration", layers: [] };
  const contacts = traceContacts(nodes, origin, direction);
  const intervals = contactIntervals(contacts);
  const layers = [];
  const diagnostics = [];
  let shift = 0,
    firstDistance = null;
  const entries = [];
  for (const interval of intervals) {
    const part = parts[interval.node];
    if (!part) {
      diagnostics.push({ node: interval.node, reason: "unmapped-part" });
      continue;
    }
    if (!part.contactMode) {
      entries.push({ interval, part, unknown: "unverified-contact-mode" });
      continue;
    }
    if (part.contactMode === "solid") {
      if (
        !interval.entry ||
        (!part.kinetic.ignoreSolidDimension && interval.traversedMetres === null)
      ) {
        entries.push({ interval, part, unknown: "incomplete-solid" });
        continue;
      }
      entries.push({ interval, part });
    } else if (part.contactMode === "plate") {
      if (interval.entry) entries.push({ interval, part });
    } else throw Error("Unknown contact mode");
  }
  for (const { interval, part, unknown } of entries) {
    const contact = interval.entry ?? interval.exit;
    firstDistance ??= contact.distance;
    if (unknown)
      return { status: "unsupported", reason: unknown, layers, diagnostics, node: interval.node };
    if (part.contactMode === "solid" && !part.kinetic.ignoreSolidDimension && interval.exit) {
      const overlap = entries.some(
        (other) =>
          other.interval.node !== interval.node &&
          other.interval.entry &&
          other.interval.entry.distance > contact.distance + 1e-7 &&
          other.interval.entry.distance < interval.exit.distance - 1e-7,
      );
      if (overlap)
        return {
          status: "unsupported",
          reason: "overlapping-armor",
          layers,
          diagnostics,
          node: interval.node,
        };
    }
    const travel = f(f(distance) + f(contact.distance - firstDistance));
    const available = interpolateTable(shell.penetrationTable, f(travel + shift));
    const cosine = Math.abs(
      contact.normal.reduce((sum, v, i) => sum + (v * direction[i]) / Math.hypot(...direction), 0),
    );
    const parameters = {
      ...part.kinetic,
      normalCosine: Math.min(1, cosine),
      angleMultiplierMax: rules.maxArmorEffectiveScale,
      integrity: 1,
    };
    const solid = part.contactMode === "solid" && !parameters.ignoreSolidDimension;
    let resistance = solid
      ? calculateSolidResistance({
          ...parameters,
          traversedMetres: interval.traversedMetres,
          nominalFloorScale: 0,
        })
      : calculatePlateResistance(parameters);
    const caliber = f(shell.damageCaliber * 1000),
      normal = resistance.normalEquivalent;
    const breach = caliber >= f(rules.armorBreachK * normal);
    let ricochetProbability = 0;
    if (parameters.allowRicochet && !breach && normal > 0) {
      if (!shell.compiledRicochet)
        return { status: "unsupported", reason: "missing-ricochet", layers, diagnostics };
      ricochetProbability = evaluateSlopeTable(
        shell.compiledRicochet,
        f(caliber / normal),
        parameters.normalCosine,
      );
    }
    if (shell.compiledSlope && !breach && caliber > rules.minCaliberForSlopeEffect && normal > 0) {
      const lookup = evaluateSlopeTable(
        shell.compiledSlope,
        f(caliber / normal),
        parameters.normalCosine,
      );
      resistance = applySlopeResistance(
        resistance,
        lookup,
        parameters.effectiveMax,
        rules.maxArmorEffectiveScale,
      );
    }
    const required = solid
      ? resistance.effectiveEquivalent
      : Math.max(resistance.effectiveEquivalent, resistance.armorThrough);
    const penetrated = available >= required;
    const remaining = Math.max(0, f(available - required));
    layers.push({
      node: interval.node,
      contact,
      mode: solid ? "solid" : "plate",
      resistance,
      required,
      available,
      remaining,
      penetrated,
      ricochetProbability,
      breach,
    });
    if (!penetrated) return { status: "stopped", layers, diagnostics, initial };
    shift = penetrationShift(shell.penetrationTable, remaining, travel, 1, Math.max(0, shift));
  }
  return { status: layers.length ? "path-penetrated" : "miss", layers, diagnostics, initial };
}
