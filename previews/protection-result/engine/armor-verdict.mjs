// Exterior armor before the first internal component is a different question
// from traversing the entire vehicle. Keep the complete solver result intact.
export function armorPathVerdict(analysis, parts, boundary) {
  if (analysis.status === "miss") return "miss";
  if (boundary && !boundary.available) return analysis.layers[0]?.penetrated === false ? "stopped" : "unknown";
  if (boundary?.available && boundary.distance === null) return analysis.status === "stopped" ? "stopped" : "unknown";
  let exterior = false;
  for (const layer of analysis.layers) {
    if (Number.isFinite(boundary?.distance) && (layer.firstContactDistance ?? layer.contact?.distance) >= boundary.distance - 1e-5)
      return exterior ? "penetrated" : "unknown";
    const members = layer.members.map(({ node }) => parts[node]);
    if (members.some(part => !part)) return "unknown";
    const internal = members.some(part => part.internal);
    if (internal) {
      // A mixed seam group cannot attribute a stop solely to the exterior.
      if (members.some(part => !part.internal) && !layer.penetrated) return "unknown";
      return exterior ? "penetrated" : "unknown";
    }
    exterior = true;
    if (!layer.penetrated) return "stopped";
  }
  if (analysis.status === "miss") return "miss";
  // An unresolved internal contact is enough to delimit the exterior prefix,
  // but an unresolved exterior plate must remain unknown.
  if (exterior && analysis.node && parts[analysis.node]?.internal) return "penetrated";
  if (exterior && analysis.status === "path-penetrated") return "penetrated";
  return "unknown";
}
