export type TreeTouchPoint = { x: number; y: number };
export type TreePinch = {
  zoom: number;
  distance: number;
  anchor: TreeTouchPoint;
};
export type TreePinchView = {
  zoom: number;
  anchor: TreeTouchPoint;
  center: TreeTouchPoint;
};
export const TREE_MIN_ZOOM = 0.1;
export const TREE_MAX_ZOOM = 1.4;
export const clampTreeZoom = (zoom: number) =>
  Math.max(TREE_MIN_ZOOM, Math.min(TREE_MAX_ZOOM, zoom));
export const fitTreeZoom = (viewportWidth: number, treeWidth: number) =>
  clampTreeZoom(Math.min(1, Math.max(1, viewportWidth - 24) / Math.max(1, treeWidth)));
export const stepTreeZoom = (zoom: number, delta: number) =>
  clampTreeZoom(Math.round((zoom + delta) * 100) / 100);

/** Retain the last touchmove even if touchend arrives before the next animation frame. */
export function createTreePinchQueue(
  apply: (view: TreePinchView) => void,
  frames: { request: (callback: () => void) => number; cancel: (handle: number) => void },
) {
  let handle: number | null = null;
  let latest: TreePinchView | null = null;
  const clear = () => {
    if (handle !== null) frames.cancel(handle);
    handle = null;
    latest = null;
  };
  const flush = () => {
    const view = latest;
    clear();
    if (view) apply(view);
  };
  return {
    push(view: TreePinchView) {
      latest = view;
      if (handle === null) handle = frames.request(flush);
    },
    flush,
    clear,
  };
}
const valid = (point: TreeTouchPoint) => Number.isFinite(point.x) && Number.isFinite(point.y);
const centerOf = (a: TreeTouchPoint, b: TreeTouchPoint) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
export function beginTreePinch(
  zoom: number,
  origin: TreeTouchPoint,
  a: TreeTouchPoint,
  b: TreeTouchPoint,
): TreePinch | null {
  if (!Number.isFinite(zoom) || zoom <= 0 || ![origin, a, b].every(valid)) return null;
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  if (distance < 1) return null;
  const center = centerOf(a, b);
  return {
    zoom,
    distance,
    anchor: { x: (center.x - origin.x) / zoom, y: (center.y - origin.y) / zoom },
  };
}
export function updateTreePinch(
  pinch: TreePinch,
  a: TreeTouchPoint,
  b: TreeTouchPoint,
): TreePinchView | null {
  if (![a, b].every(valid)) return null;
  return {
    zoom: clampTreeZoom((pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance),
    anchor: pinch.anchor,
    center: centerOf(a, b),
  };
}
/** Use the current DOM origin: the canvas gains auto margins when it fits the viewport. */
export function treePinchScroll(
  view: TreePinchView,
  origin: TreeTouchPoint,
  scroll: TreeTouchPoint,
) {
  return {
    x: scroll.x + origin.x + view.anchor.x * view.zoom - view.center.x,
    y: scroll.y + origin.y + view.anchor.y * view.zoom - view.center.y,
  };
}
