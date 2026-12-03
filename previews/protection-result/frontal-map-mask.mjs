import presentation from "../../data/protection-presentation.json" with { type: "json" };
import { isRunningTrack, isRunningWheel } from "./frontal-map.mjs";

export function frontalFenderMask(vehicleId) {
  return Object.hasOwn(presentation.frontalFenderMasks, vehicleId) ? presentation.frontalFenderMasks[vehicleId] : null;
}

// Keep the same sorted, one-based IDs as createFrontalSampler. Only exact
// identities are safe: mixed roots and numbered neighbors are not aliases.
export function createFrontalPartLookup(parts = {}) {
  const ids = new Map(Object.keys(parts).sort().map((name, i) => [name, i + 1]));
  return node => {
    const name = Object.hasOwn(parts, node) ? node : `${node}_dm`;
    return { part: ids.has(name) ? parts[name] : undefined, id: ids.get(name) ?? 0 };
  };
}

// Display policy only: barrels and tracks retain their original material.
// Their collision/shot results remain available to the actual solver.
export function isUnpaintedProtectionPart(node, part) {
  return isRunningTrack(node, part) || isRunningWheel(node)
    || /^(?:(?:gun|cannon)_)?barrel(?:_\d+)*(?:_dm)?$/i.test(node)
    || /^(?:tank_barrel|tank_traks)$/.test(part?.material?.className ?? part?.properties?.armorClass ?? "");
}

export function protectionDisplayTexels(texels, surfaceTexels, excludedIds) {
  if (!surfaceTexels || !excludedIds.size) return texels;
  let display = texels;
  for (let offset = 0; offset < texels.length; offset += 4) {
    if (!excludedIds.has(surfaceTexels[offset] * 256 + surfaceTexels[offset + 1])) continue;
    if (display === texels) display = texels.slice();
    display[offset + 3] = 0;
  }
  return display;
}

export function frontalPaintKind(node, part, fenders, material = null) {
  if (isUnpaintedProtectionPart(node, part) || fenders?.nodes.includes(node)) return 0;
  // These are separate draw elements, including glass/net inside a mixed root.
  const colorName = material?.colorName ?? (typeof material?.color === "string" ? material.color : "");
  if (/(?:^|_)tracks?(?:_|$)/i.test(colorName) || /(?:^|_)barrel(?:_|$)/i.test(colorName)) return 0;
  if (/(?:^|_)glass(?:_|$)/i.test(material?.class ?? "") || /^net(?:_[a-z0-9]+)*_c$/i.test(colorName)) return 0;
  // Do not generalize decor, chassis, bone or gun: those also contain armor,
  // rubber skirts, spare tracks and the mantlet. Known parts take precedence.
  if (!part && /^(?:suspension_|ex_lantern_|bone_mg_)/i.test(node)) return 0;
  // The 88A's narrow outer fender lips share the body mesh. Carry a distinct
  // attribute through batching so the shader can mask those lips in model space.
  return node === fenders?.bodyNode ? 2 : 1;
}
