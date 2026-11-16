import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { beginTreePinch, updateTreePinch, treePinchScroll } from "./tree-pinch";
import type { TreePinch, TreePinchView, TreeTouchPoint } from "./tree-pinch";

function positionTree(frame: HTMLElement | null, view: TreePinchView | null) {
  const canvas = frame?.querySelector<HTMLElement>(".canvas-space");
  if (!frame || !canvas || !view) return;
  const rect = canvas.getBoundingClientRect();
  const scroll = treePinchScroll(
    view,
    { x: rect.left, y: rect.top },
    {
      x: frame.scrollLeft,
      y: frame.scrollTop,
    },
  );
  frame.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
}

/** Keep native single-finger scrolling and handle only a pinch that starts inside the tree. */
export function useTreePinch(
  viewport: RefObject<HTMLElement | null>,
  zoom: number,
  setZoom: (value: number) => void,
  setAutoZoom: (value: boolean) => void,
  enabled: boolean,
  identity: string,
) {
  const currentZoom = useRef(zoom);
  const pending = useRef<TreePinchView | null>(null);
  useLayoutEffect(() => {
    currentZoom.current = zoom;
    positionTree(viewport.current, pending.current);
    pending.current = null;
  }, [zoom, viewport]);
  useEffect(() => {
    const frame = viewport.current;
    if (!enabled || !frame) return;
    let pinch: TreePinch | null = null;
    let consumed = false;
    let last: TreeTouchPoint | null = null;
    let animation = 0;
    let blockedUntil = 0;
    const touches = (event: TouchEvent) =>
      Array.from(event.touches)
        .filter((touch) => touch.target instanceof Node && frame.contains(touch.target))
        .map((touch) => ({ x: touch.clientX, y: touch.clientY }));
    const start = (event: TouchEvent) => {
      cancelAnimationFrame(animation);
      const points = touches(event);
      const canvas = frame.querySelector<HTMLElement>(".canvas-space");
      if (points.length < 2 || !canvas) {
        pinch = null;
        last = points[0] || null;
        if (!consumed) blockedUntil = 0;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      pinch = beginTreePinch(
        currentZoom.current,
        { x: rect.left, y: rect.top },
        points[0],
        points[1],
      );
      if (!pinch) return;
      consumed = true;
      blockedUntil = performance.now() + 400;
      frame.setAttribute("data-tree-pinching", "true");
      setAutoZoom(false);
      if (event.cancelable) event.preventDefault();
    };
    const move = (event: TouchEvent) => {
      const points = touches(event);
      if (pinch && points.length >= 2) {
        if (event.cancelable) event.preventDefault();
        const view = updateTreePinch(pinch, points[0], points[1]);
        if (!view) return;
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() => {
          pending.current = view;
          if (Math.abs(view.zoom - currentZoom.current) < 0.00001) {
            positionTree(frame, view);
            pending.current = null;
          } else setZoom(view.zoom);
        });
      } else if (consumed && points.length === 1) {
        // A pinch's remaining finger continues panning until it is lifted.
        if (event.cancelable) event.preventDefault();
        if (last) {
          frame.scrollBy({
            left: last.x - points[0].x,
            top: last.y - points[0].y,
            behavior: "instant",
          });
        }
        last = points[0];
      }
    };
    const end = (event: TouchEvent) => {
      const points = touches(event);
      if (consumed) blockedUntil = performance.now() + 400;
      start(event);
      if (points.length === 0) {
        consumed = false;
        frame.removeAttribute("data-tree-pinching");
      }
    };
    const click = (event: MouseEvent) => {
      if (event.detail !== 0 && performance.now() < blockedUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    frame.addEventListener("touchstart", start, { passive: false });
    frame.addEventListener("touchmove", move, { passive: false });
    frame.addEventListener("touchend", end);
    frame.addEventListener("touchcancel", end);
    frame.addEventListener("click", click, true);
    return () => {
      cancelAnimationFrame(animation);
      pending.current = null;
      frame.removeAttribute("data-tree-pinching");
      frame.removeEventListener("touchstart", start);
      frame.removeEventListener("touchmove", move);
      frame.removeEventListener("touchend", end);
      frame.removeEventListener("touchcancel", end);
      frame.removeEventListener("click", click, true);
    };
  }, [viewport, setZoom, setAutoZoom, enabled, identity]);
}
