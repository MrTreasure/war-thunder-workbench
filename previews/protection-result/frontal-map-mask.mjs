import presentation from "../../data/protection-presentation.json" with { type: "json" };
import { isRunningTrack, isRunningWheel } from "./frontal-map.mjs";

export function frontalFenderMask(vehicleId) {
  return Object.hasOwn(presentation.frontalFenderMasks, vehicleId) ? presentation.frontalFenderMasks[vehicleId] : null;
}

export function frontalPaintKind(node, part, fenders) {
  if (isRunningTrack(node, part) || isRunningWheel(node) || fenders?.nodes.includes(node)) return 0;
  // The 88A's narrow outer fender lips share the body mesh. Carry a distinct
  // attribute through batching so the shader can mask those lips in model space.
  return node === fenders?.bodyNode ? 2 : 1;
}
