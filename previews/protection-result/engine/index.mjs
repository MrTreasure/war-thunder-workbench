import ammunitionLibrary from "../../../data/protection-ammunition.json" with { type: "json" };
import { compileCollision, traceContacts, contactIntervals } from "../geometry.mjs";
import { inspectionThickness } from "../armor-inspection.mjs";
import { analyzeKineticPath } from "../shot.mjs";
import { shellPenetration } from "../ballistics.mjs";
import { previewFragments } from "../fragment-preview.mjs";
import {
  ENGINE_SCHEMA,
  ENGINE_COORDINATES,
  OUTCOME_CODES,
  requireCondition,
  normalizeRequest,
  validateDistance,
  vector,
  classifyProtection,
  intersectedInternals,
} from "./contract.mjs";
import { primaryEvents, trajectory, fragmentEvents } from "./events.mjs";
import { calculatePartHealthReduction } from "./part-health.mjs";
import { accumulateCrewDamage, entersCrewDeathBranch } from "./crew-state.mjs";
import { selectDamageEffectRule, drawHitEffects, drawKillEffect } from "./damage-effects.mjs";
import { createReconstruction } from "./reconstruction.mjs";
import { frontalDirection, frontalMapFrame, frontalMapOrigin, isRunningTrack, isRunningWheel, writeFrontalMapTexel } from "../frontal-map.mjs";
export { ENGINE_SCHEMA, ENGINE_COORDINATES, EngineError, OUTCOME_CODES } from "./contract.mjs";
const defaultPause = () => new Promise((resolve) => setTimeout(resolve, 12));

export function createProtectionEngine(dataset, { datasetId = null } = {}) {
  requireCondition(
    datasetId === null || (typeof datasetId === "string" && /^[a-f0-9]{64}$/.test(datasetId)),
    "INVALID_DATASET_ID",
    "Expected a verified archive SHA-256 identifier",
  );
  requireCondition(
    dataset?.schema === 1 &&
      typeof dataset.vehicleId === "string" &&
      dataset.vehicleId.length > 0 &&
      Array.isArray(dataset.collision?.nodes) &&
      Array.isArray(dataset.shells) &&
      dataset.parts &&
      dataset.rules,
    "INVALID_DATASET",
    "Incomplete normalized vehicle dataset",
  );
  // Own a snapshot: caller mutations and experiment results cannot alter physics
  // for later shots. BVH compilation happens once per engine, not per request.
  const data = structuredClone(dataset);
  requireCondition(new Set(data.shells.map(shell => shell.id)).size === data.shells.length, "INVALID_DATASET", "Duplicate ammunition identity");
  data.shells = [...new Map([...data.shells, ...structuredClone(ammunitionLibrary.shells)].map(shell => [shell.id, shell])).values()];
  const ammunition = new Map(data.shells.map((shell) => [shell.id, shell]));
  requireCondition(
    ammunition.size === data.shells.length,
    "INVALID_DATASET",
    "Duplicate ammunition identity",
  );
  const nodes = compileCollision(data.collision.nodes);
  const exteriorNodes = nodes.filter(node => node.enabled && (node.behavior & 1) &&
    data.parts[node.name] && !data.parts[node.name].internal);
  const exteriorBounds = exteriorNodes.length ? [0, 1, 2].map(axis => [
    Math.min(...exteriorNodes.map(node => node.bounds[axis][0])),
    Math.max(...exteriorNodes.map(node => node.bounds[axis][1])),
  ]) : null;
  const reconstruction = createReconstruction(data, nodes);
  const capabilities = Object.freeze({
    schemaVersion: ENGINE_SCHEMA,
    backend: "javascript",
    vehicleId: data.vehicleId,
    datasetId,
    coordinateSystem: ENGINE_COORDINATES,
    targetState: "fresh",
    pose: "exported-rest-pose",
    ricochet: "probability-only",
    kineticAmmoIds: Object.freeze(
      data.shells.filter((s) => s.penetrationTable?.length).map((s) => s.id),
    ),
    kineticPath: "conditional-no-ricochet",
    hpDamage: false,
    resolvedDamageArithmetic: "native-isolated-inputs",
    resolvedEffectSelection: "native-compiled-records",
    nativeFragments: false,
    fragmentGeometry: "experimental",
    persistentDamage: false,
    fullClientParityVerified: false,
    reconstruction: "persistent-local-model",
  });
  function resolve(input) {
    return normalizeRequest(input, data.vehicleId, ammunition);
  }
  function calculate(request, direction = request.ray.direction, origin = request.ray.origin, centerContacts) {
    return analyzeKineticPath({
      nodes,
      parts: data.parts,
      shell: ammunition.get(request.ammoId),
      rules: data.rules,
      distance: request.distanceM,
      origin,
      direction,
      centerContacts,
    });
  }
  function evaluate(input) {
    const request = resolve(input),
      analysis = calculate(request);
    const first =
      analysis.layers[0]?.contact ??
      traceContacts(nodes, request.ray.origin, request.ray.direction).find(
        (hit) => hit.facing === "front" && data.parts[hit.node],
      ) ??
      null;
    return {
      schemaVersion: ENGINE_SCHEMA,
      coordinateSystem: ENGINE_COORDINATES,
      vehicleId: data.vehicleId,
      datasetId,
      request,
      analysis,
      first,
      internals: intersectedInternals(analysis, data.parts),
      verdicts: {
        entry: classifyProtection(analysis, "entry"),
        path: classifyProtection(analysis, "path"),
      },
      trajectory: trajectory(analysis, first),
      events: primaryEvents(analysis, data.parts),
      verification: {
        fullClientParityVerified: false,
        targetState: "fresh",
        hpDamage: "not-evaluated",
        penetration: "isolated-native-branches",
        nativeFragments: "not-evaluated",
      },
      experiments: { fragmentGeometry: null },
    };
  }
  async function simulate(
    input,
    { cancelled = () => false, pause = defaultPause, onProgress = () => {} } = {},
  ) {
    if (cancelled()) return null;
    const result = evaluate(input);
    onProgress({ stage: "primary", completed: 1, total: 1 });
    if (result.request.experiments.fragmentGeometry.enabled) {
      const preview = await previewFragments({
        analysis: result.analysis,
        nodes,
        parts: data.parts,
        shell: ammunition.get(result.request.ammoId),
        direction: result.request.ray.direction,
        sourceIndex: result.request.experiments.fragmentGeometry.sourceIndex,
        cancelled,
        pause,
        progress: (completed, total) =>
          onProgress({ stage: "fragment-geometry", completed, total }),
      });
      if (!preview || cancelled()) return null;
      result.experiments.fragmentGeometry = {
        basis: "geometric-illustration",
        result: preview,
        events: fragmentEvents(preview, data.parts),
      };
    }
    return cancelled() ? null : result;
  }
  async function* sampleGrid(input, grid, { cancelled = () => false, pause = defaultPause } = {}) {
    const request = resolve(input),
      { width, height, criterion = "entry" } = grid;
    requireCondition(
      Number.isInteger(width) &&
        Number.isInteger(height) &&
        width > 0 &&
        height > 0 &&
        width * height <= 20000,
      "INVALID_GRID",
      "Grid must contain 1 to 20000 samples",
    );
    requireCondition(
      ["entry", "path"].includes(criterion),
      "INVALID_CRITERION",
      "Unknown protection criterion",
    );
    const corner = vector(grid.corner, "grid corner"),
      dx = vector(grid.dx, "grid dx"),
      dy = vector(grid.dy, "grid dy");
    let sliceStart = performance.now();
    for (let y = 0; y < height; y += 2) {
      if (cancelled()) return;
      const rows = Math.min(2, height - y),
        values = new Uint8Array(width * rows);
      for (let row = 0; row < rows; row++)
        for (let x = 0; x < width; x++) {
          const direction = corner.map(
            (v, i) => v + (dx[i] * (x + 0.5)) / width + (dy[i] * (y + row + 0.5)) / height,
          );
          requireCondition(
            Number.isFinite(Math.hypot(...direction)) &&
              Math.hypot(...direction) >= 1e-12 &&
              direction.every(Number.isFinite),
            "INVALID_VECTOR",
            "Invalid grid ray",
          );
          values[row * width + x] =
            OUTCOME_CODES[classifyProtection(calculate(request, direction), criterion)];
          if (performance.now() - sliceStart > 8) {
            await pause();
            if (cancelled()) return;
            sliceStart = performance.now();
          }
        }
      if (cancelled()) return;
      yield { row: y, rows, width, height, completed: y + rows, values };
      await pause();
    }
  }
  async function* sampleFrontalMap({ ammoId, distanceM }, { cancelled = () => false, pause = defaultPause } = {}) {
    requireCondition(exteriorBounds?.every(([min, max]) => Number.isFinite(min) && Number.isFinite(max) && max > min),
      "INVALID_GRID", "Missing frontal collision bounds");
    const frame = frontalMapFrame(exteriorBounds), { width, height } = frame;
    const request = resolve({ schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES,
      vehicleId: data.vehicleId, ammoId, distanceM, targetState: "fresh",
      ray: { origin: frontalMapOrigin(frame, 0, 0), direction: frontalDirection } });
    let sliceStart = performance.now();
    for (let y = 0; y < height; y += 4) {
      if (cancelled()) return;
      const rows = Math.min(4, height - y), texels = new Uint8Array(width * rows * 4);
      for (let row = 0; row < rows; row++) for (let x = 0; x < width; x++) {
        const origin = frontalMapOrigin(frame, x, y + row);
        // The existing solver rounds its centre ray before tracing.
        const contacts = traceContacts(nodes, origin.map(Math.fround), frontalDirection);
        const surface = contacts.find(hit => hit.facing === "front" && data.parts[hit.node] && !data.parts[hit.node].internal);
        // Running gear is outside the paint mask; it still participates in the shot solver.
        if (surface && !isRunningTrack(surface.node, data.parts[surface.node]) && !isRunningWheel(surface.node)) {
          const verdict = classifyProtection(calculate(request, frontalDirection, origin, contacts), "path");
          writeFrontalMapTexel(texels, (row * width + x) * 4, OUTCOME_CODES[verdict], surface.point[0], frame);
        }
        if (performance.now() - sliceStart > 8) {
          await pause();
          if (cancelled()) return;
          sliceStart = performance.now();
        }
      }
      if (cancelled()) return;
      yield { row: y, completed: y + rows, frame, texels };
      await pause();
    }
  }
  function ballistics({ ammoId, distanceM }) {
    const shell = ammunition.get(ammoId);
    validateDistance(shell, distanceM);
    const penetrationMm = shellPenetration(shell, distanceM);
    return {
      schemaVersion: ENGINE_SCHEMA,
      ammoId,
      distanceM,
      penetrationMm,
      status: penetrationMm === null ? "unsupported" : "available",
    };
  }
  function inspect({ origin, direction, internalOnly = false }) {
    const rayOrigin = vector(origin, "inspection origin");
    const rayDirection = vector(direction, "inspection direction");
    requireCondition(Math.hypot(...rayDirection) > 1e-12, "INVALID_VECTOR", "Empty inspection ray");
    const contacts = traceContacts(nodes, rayOrigin, rayDirection);
    const first = contacts.find((contact) =>
      data.parts[contact.node] && (!internalOnly || data.parts[contact.node].internal));
    if (!first) return null;
    const part = data.parts[first.node];
    const intervals = !part.internal && part.contactMode === "solid" && !part.kinetic.ignoreSolidDimension
      ? contactIntervals(contacts) : [];
    return { ...first, inspectionThickness: inspectionThickness(part, first, intervals) };
  }
  function advanceResolvedDamage({ part, crew = null }) {
    const partState = calculatePartHealthReduction(part);
    const crewState = crew === null ? null : accumulateCrewDamage({ ...crew, damage: part.damage });
    return {
      part: partState,
      crew: crewState,
      crewDeathBranch: crewState === null ? null : entersCrewDeathBranch({
        alive: crewState.alive, minimum: crew.minimum, reserveCredit: crew.reserveCredit,
      }),
      vehicleDestroyed: null,
      basis: "caller-supplied-resolved-damage-and-runtime-state",
    };
  }
  function resolveCompiledEffects({ rules, event, seed, mask = 0, flag = 0 }) {
    requireCondition([seed, mask].every(value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff)
      && Number.isInteger(flag) && flag >= 0 && flag <= 255, "INVALID_EFFECT_STATE", "Invalid effect runtime state");
    const selected = selectDamageEffectRule(rules, event);
    const rule = selected === null ? null : rules[selected];
    requireCondition(rule === null || (rule.payload && typeof rule.payload === "object"),
      "INVALID_EFFECT_PAYLOAD", "Missing compiled effect payload");
    const effects = rule === null ? { seed, mask, flag } : (event.kind === 0 ? drawHitEffects : drawKillEffect)({
      ...rule.payload, seed, mask, flag,
    });
    return { selected, ...effects, vehicleDestroyed: null, basis: "caller-supplied-compiled-effect-records" };
  }
  async function fire(input, options) {
    const result = await reconstruction.fire(evaluate(input), ammunition.get(input.ammoId), options);
    if (!result) return null;
    result.events = primaryEvents(result.analysis, data.parts);
    result.internals = intersectedInternals(result.analysis, data.parts);
    result.trajectory = trajectory(result.analysis, result.first);
    result.verification = { ...result.verification, hpDamage: "local-reconstruction", targetState: "persistent-local-reconstruction" };
    return result;
  }
  return Object.freeze({ capabilities, evaluate, simulate, sampleGrid, sampleFrontalMap, ballistics, inspect, advanceResolvedDamage, resolveCompiledEffects,
    fire, resetDamage: reconstruction.reset, damageState: reconstruction.snapshot });
}
