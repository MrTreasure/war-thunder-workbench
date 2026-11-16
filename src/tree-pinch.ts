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
    zoom: Math.max(
      0.5,
      Math.min(1.4, (pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance),
    ),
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
