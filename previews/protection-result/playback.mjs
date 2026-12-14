// Only schedules engine events on a normalized demonstration timeline. No
// collision, component classification or damage inference belongs in replay.
import { createShotTimeline, shotTimelineState } from "./shot-timeline.mjs";
export function playbackState(result, progress, timeline = createShotTimeline(result)) {
  const state = shotTimelineState(timeline, progress);
  const t = state.progress;
  const first = result.trajectory.entryDistanceM,
    end = result.trajectory.endDistanceM;
  const pathProgress = state.pathProgress;
  const distance = first + (end - first) * pathProgress;
  const arrived =
    t < 0.2
      ? []
      : (result.events ?? []).filter(
          (event) =>
            (event.type === "armor-contact" || event.type === "component-contact") &&
            event.distanceM <= distance + 1e-7,
        );
  return {
    ...state,
    progress: t,
    pathProgress,
    distance,
    reached: arrived
      .filter((e) => e.type === "armor-contact")
      .map((e) => result.analysis.layers[e.layerIndex]),
    internals: [
      ...new Set(arrived.filter((e) => e.type === "component-contact").map((e) => e.partId)),
    ],
  };
}
