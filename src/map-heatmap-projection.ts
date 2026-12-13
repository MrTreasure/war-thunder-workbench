export type HeatmapWorldBounds = readonly [readonly [number, number], readonly [number, number]];

export const HEATMAP_BOUNDS_TOLERANCE_M = 0.001;

export type HeatmapImageProjection =
  | {
      status: "known" | "mismatch";
      reason: null;
      rect: { x: number; y: number; width: number; height: number };
    }
  | {
      status: "missing";
      reason:
        | "source-bounds-unavailable"
        | "target-bounds-unavailable"
        | "invalid-viewport"
        | "invalid-projection";
      rect: null;
    };

export function isHeatmapWorldBounds(value: unknown): value is HeatmapWorldBounds {
  if (!Array.isArray(value) || value.length !== 2) return false;
  if (
    !value.every(
      (point) =>
        Array.isArray(point) &&
        point.length === 2 &&
        point.every((n) => typeof n === "number" && Number.isFinite(n)),
    )
  )
    return false;
  const [[x0, z0], [x1, z1]] = value;
  return x1 > x0 && z1 > z0 && Number.isFinite(x1 - x0) && Number.isFinite(z1 - z0);
}

export function projectHeatmapImage(
  sourceBounds: unknown,
  targetBounds: unknown,
  viewport: { width: number; height: number } = { width: 1000, height: 1000 },
): HeatmapImageProjection {
  if (!isHeatmapWorldBounds(sourceBounds))
    return { status: "missing", reason: "source-bounds-unavailable", rect: null };
  if (!isHeatmapWorldBounds(targetBounds))
    return { status: "missing", reason: "target-bounds-unavailable", rect: null };
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  )
    return { status: "missing", reason: "invalid-viewport", rect: null };
  const [[sx0, sz0], [sx1, sz1]] = sourceBounds;
  const [[tx0, tz0], [tx1, tz1]] = targetBounds;
  const rect = {
    x: ((sx0 - tx0) / (tx1 - tx0)) * viewport.width,
    y: ((tz1 - sz1) / (tz1 - tz0)) * viewport.height,
    width: ((sx1 - sx0) / (tx1 - tx0)) * viewport.width,
    height: ((sz1 - sz0) / (tz1 - tz0)) * viewport.height,
  };
  if (!Object.values(rect).every(Number.isFinite) || rect.width <= 0 || rect.height <= 0)
    return { status: "missing", reason: "invalid-projection", rect: null };
  const equal = [sx0 - tx0, sz0 - tz0, sx1 - tx1, sz1 - tz1].every(
    (delta) => Math.abs(delta) <= HEATMAP_BOUNDS_TOLERANCE_M,
  );
  return { status: equal ? "known" : "mismatch", reason: null, rect };
}
