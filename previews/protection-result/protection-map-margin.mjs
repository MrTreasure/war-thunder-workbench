// Display field only. The already computed verdict remains authoritative; the
// field retains its real signed penetration reserve instead of voting on 1/2.
export function protectionMapMargin(analysis, parts, criterion, boundary, verdict) {
  if (!['penetrated', 'stopped'].includes(verdict)) return NaN;
  let margin = Infinity;
  for (const layer of analysis.layers) {
    if (criterion === 'armor') {
      if (Number.isFinite(boundary?.distance) && (layer.firstContactDistance ?? layer.contact?.distance) >= boundary.distance - 1e-5) break;
      if (layer.members.some(({ node }) => parts[node]?.internal)) break;
    }
    if (!Number.isFinite(layer.available) || !Number.isFinite(layer.required)) return NaN;
    margin = Math.min(margin, layer.available - layer.required);
    if (!layer.penetrated) break;
  }
  if (!Number.isFinite(margin) || (verdict === 'stopped' ? margin >= 0 : margin < 0)) return NaN;
  return margin;
}
