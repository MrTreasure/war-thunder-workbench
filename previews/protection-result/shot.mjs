import { traceContacts, contactIntervals, rayMayHitModel } from "./geometry.mjs";
import {
  calculatePlateResistance,
  calculateSolidResistance,
  applySlopeResistance,
} from "./armor.mjs";
import { shellPenetration, interpolateTable, penetrationShift } from "./ballistics.mjs";
import { evaluateSlopeTable } from "./slope.mjs";
import { traceRayOrigins } from "./trace-pattern.mjs";
import { groupRayContacts } from "./multiray-group.mjs";
import { aggregateArmorGroup } from "./armor-group.mjs";
import { separateSerialArmor } from "./serial-armor.mjs";
const f = Math.fround;

// Computes the fresh, straight, non-ricocheting kinetic branch. Contact-mode
// authorization is explicit: the caller cannot silently infer it from a mesh.
export function analyzeKineticPath({ nodes, parts, shell, rules, distance, origin, direction, centerContacts }) {
  const initial = shellPenetration(shell, distance);
  if (initial === null) return { status: "unsupported", reason: "missing-penetration", layers: [] };
  const unitDirection = direction.map((v) => v / Math.hypot(...direction));
  const footprint =
    (shell.compiledTracePattern?.caliberMm ?? f(shell.damageCaliber * 1000)) * 0.0005;
  if (
    unitDirection.every(Number.isFinite) &&
    !rayMayHitModel(nodes, origin, unitDirection, footprint + 1e-5)
  )
    return { status: "miss", layers: [], diagnostics: [], initial };
  const origins = traceRayOrigins(
    origin,
    unitDirection,
    shell.compiledTracePattern ?? {
      caliberMm: f(shell.damageCaliber * 1000),
      points: [],
    },
  );
  const layers = [],
    diagnostics = [],
    rows = [];
  let shift = 0,
    firstDistance = null;
  origins.forEach((rayOrigin, ray) => {
    const contacts = ray === 0 && centerContacts ? centerContacts : traceContacts(nodes, rayOrigin, unitDirection);
    for (const interval of contactIntervals(contacts)) {
      const part = parts[interval.node];
      if (!part) {
        if (ray === 0) diagnostics.push({ node: interval.node, reason: "unmapped-part" });
        continue;
      }
      if (part.contactMode === "plate" && !interval.entry) continue;
      const contact = interval.entry ?? interval.exit;
      let unknown = !part.contactMode ? "unverified-contact-mode" : null;
      const solid = part.contactMode === "solid" && !part.kinetic.ignoreSolidDimension;
      if (solid && (!interval.entry || interval.traversedMetres === null))
        unknown = "incomplete-solid";
      const cosine = Math.min(
        1,
        Math.abs(contact.normal.reduce((sum, v, i) => sum + v * unitDirection[i], 0)),
      );
      rows.push({
        part: interval.node,
        interval,
        unknown,
        ray,
        cosine,
        distance: contact.distance,
        exit: solid && interval.exit ? interval.exit.distance : contact.distance,
        traversal: solid ? (interval.traversedMetres ?? 0) : 0,
      });
    }
  });
  const grouped = separateSerialArmor(groupRayContacts(
    rows,
    origins.length,
    shell.compiledTracePattern?.caliberMm ?? f(shell.damageCaliber * 1000),
  ), rows);
  const groups = [];
  for (const row of grouped) {
    const existing = row.group > 0 ? groups.find((group) => group.id === row.group) : null;
    if (existing) existing.rows.push(row);
    else groups.push({ id: row.group, rows: [row] });
  }
  for (const group of groups) {
    const members = [];
    for (const row of group.rows) {
      const unresolved = row.memberIndices.map((i) => rows[i]).find((c) => c.unknown);
      if (unresolved)
        return {
          status: "unsupported",
          reason: unresolved.unknown,
          layers,
          diagnostics,
          node: row.part,
        };
      const part = parts[row.part];
      const original = rows[row.normalIndex].interval;
      const rawContact = original.entry ?? original.exit;
      const contact = {
        ...rawContact,
        distance: row.distance,
        point: origins[row.ray].map((v, i) => v + unitDirection[i] * row.distance),
        incidenceDegrees: (Math.acos(row.cosine) * 180) / Math.PI,
      };
      const parameters = {
        ...part.kinetic,
        normalCosine: row.cosine,
        angleMultiplierMax: rules.maxArmorEffectiveScale,
        integrity: 1,
      };
      const solid = part.contactMode === "solid" && !parameters.ignoreSolidDimension;
      let resistance = solid
        ? calculateSolidResistance({
            ...parameters,
            traversedMetres: row.traversal,
            nominalFloorScale: 0,
          })
        : calculatePlateResistance(parameters);
      const caliber = f(shell.damageCaliber * 1000);
      const breach = caliber >= f(rules.armorBreachK * resistance.normalEquivalent);
      if (breach) resistance = { ...resistance, effectiveEquivalent: resistance.normalEquivalent };
      members.push({
        node: row.part,
        contact,
        exitContact: original.exit ?? null,
        parameters,
        solid,
        breach,
        coverage: row.coverage,
        resistance: {
          ...resistance,
          equivalentMax: parameters.equivalentMax,
          effectiveMax: parameters.effectiveMax,
        },
      });
    }
    const combined =
      members.length > 1
        ? aggregateArmorGroup(
            members.map((m) => ({ ...m.resistance, coverage: m.coverage })),
            rules,
          )
        : { selected: 0, resistance: members[0].resistance, mode: "single" };
    if (combined.selected < 0) continue;
    const primary = members[combined.selected];
    const { contact, parameters, solid, breach } = primary;
    const interval = { node: primary.node };
    let resistance = combined.resistance;
    firstDistance ??= contact.distance;
    const travel = f(f(distance) + f(contact.distance - firstDistance));
    const available = interpolateTable(shell.penetrationTable, f(travel + shift));
    const caliber = f(shell.damageCaliber * 1000),
      normal = resistance.normalEquivalent;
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
        resistance.effectiveMax,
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
      members: members.map((m) => ({ node: m.node, coverage: m.coverage })),
      aggregation: combined.mode,
      contact,
      firstContactDistance: Math.min(...group.rows.flatMap(row => row.memberIndices.map(index => rows[index].distance))),
      exitContact: primary.exitContact,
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
