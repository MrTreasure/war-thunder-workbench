export const ENGINE_SCHEMA = 1;
export const ENGINE_COORDINATES = "dagor-world-metres";
export const OUTCOME_CODES = Object.freeze({ miss: 0, penetrated: 1, stopped: 2, unknown: 3 });
export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}
export function requireCondition(condition, code, message) {
  if (!condition) throw new EngineError(code, message);
}
export function vector(value, label) {
  requireCondition(
    Array.isArray(value) && value.length === 3 && value.every(Number.isFinite),
    "INVALID_VECTOR",
    `Invalid ${label}`,
  );
  return [...value];
}
export function classifyProtection(analysis, criterion = "entry") {
  if (criterion === "entry" && analysis.layers.length)
    return analysis.layers[0].penetrated ? "penetrated" : "stopped";
  if (analysis.status === "path-penetrated") return "penetrated";
  if (analysis.status === "stopped") return "stopped";
  return analysis.status === "miss" ? "miss" : "unknown";
}
export function intersectedInternals(analysis, parts) {
  return [
    ...new Set(
      analysis.layers
        .flatMap((layer) => layer.members.map((m) => m.node))
        .filter((name) => parts[name]?.internal),
    ),
  ];
}
const requestKeys = new Set([
  "schemaVersion",
  "coordinateSystem",
  "vehicleId",
  "ammoId",
  "distanceM",
  "ray",
  "targetState",
  "experiments",
]);
export function normalizeRequest(request, vehicleId, ammunition) {
  requireCondition(
    request && typeof request === "object",
    "INVALID_REQUEST",
    "Missing shot request",
  );
  requireCondition(
    Object.keys(request).every((key) => requestKeys.has(key)),
    "INVALID_REQUEST",
    "Unknown shot option",
  );
  requireCondition(
    request.schemaVersion === ENGINE_SCHEMA,
    "SCHEMA_MISMATCH",
    "Unsupported engine schema",
  );
  requireCondition(
    request.coordinateSystem === ENGINE_COORDINATES,
    "COORDINATE_MISMATCH",
    "Use original game coordinates in metres",
  );
  requireCondition(
    request.vehicleId === vehicleId,
    "VEHICLE_MISMATCH",
    "Request does not match the compiled vehicle",
  );
  requireCondition(
    request.targetState === "fresh",
    "UNSUPPORTED_TARGET_STATE",
    "Persistent target damage is not supported",
  );
  const shell = ammunition.get(request.ammoId);
  validateDistance(shell, request.distanceM);
  const origin = vector(request.ray?.origin, "ray origin");
  const direction = vector(request.ray?.direction, "ray direction"),
    length = Math.hypot(...direction);
  requireCondition(
    Number.isFinite(length) && length >= 1e-12,
    "INVALID_VECTOR",
    "Zero or overflowing ray direction",
  );
  const experiments = request.experiments ?? {};
  requireCondition(
    Object.keys(experiments).every((key) => key === "fragmentGeometry"),
    "UNSUPPORTED_EXPERIMENT",
    "Unknown experimental feature",
  );
  requireCondition(
    typeof experiments === "object" && !Array.isArray(experiments),
    "INVALID_EXPERIMENT",
    "Expected experiment options",
  );
  const fragment = experiments.fragmentGeometry ?? { enabled: false, sourceIndex: null };
  requireCondition(
    fragment &&
      typeof fragment.enabled === "boolean" &&
      Object.keys(fragment).every((key) => key === "enabled" || key === "sourceIndex"),
    "INVALID_EXPERIMENT",
    "Invalid fragment preview options",
  );
  const index = fragment.sourceIndex ?? null;
  requireCondition(
    index === null || (Number.isInteger(index) && index >= 0),
    "INVALID_EXPERIMENT",
    "Invalid fragment source index",
  );
  return {
    schemaVersion: ENGINE_SCHEMA,
    coordinateSystem: ENGINE_COORDINATES,
    vehicleId,
    ammoId: shell.id,
    distanceM: request.distanceM,
    targetState: "fresh",
    ray: { origin, direction },
    experiments: { fragmentGeometry: { enabled: fragment.enabled, sourceIndex: index } },
  };
}
export function validateDistance(shell, distance) {
  requireCondition(
    !!shell,
    "UNKNOWN_AMMUNITION",
    "Ammunition is not present in the compiled dataset",
  );
  requireCondition(
    Number.isFinite(distance) && distance >= 0 && distance <= shell.maxDistance,
    "INVALID_DISTANCE",
    "Distance is outside the ammunition model range",
  );
}
