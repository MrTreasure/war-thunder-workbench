export function penetrationReadout(payload, parts, criterion = "armor") {
  const analysis = payload.analysis;
  const verdict = criterion === "path" ? payload.verdicts.path : payload.verdicts.armor;
  const layers = [];
  for (const layer of analysis.layers) {
    if (criterion === "armor" && Number.isFinite(payload.entryBoundary?.distance) && (layer.firstContactDistance ?? layer.contact?.distance) >= payload.entryBoundary.distance - 1e-5) break;
    if (criterion === "armor" && layer.members.some(({ node }) => parts[node]?.internal)) break;
    layers.push(layer);
    if (!layer.penetrated) break;
  }
  const known = layers.length > 0 && layers.every(layer => Number.isFinite(layer.required));
  return { verdict, title: ({ penetrated: "可击穿", stopped: "不可击穿", unknown: "待核对", miss: "未命中" })[verdict] ?? "待核对",
    armorMm: known && ["penetrated", "stopped"].includes(verdict) ? layers.reduce((sum, layer) => sum + layer.required, 0) : null,
    penetrationMm: Number.isFinite(analysis.initial) ? analysis.initial : null,
    scope: criterion === "armor" ? "入口装甲路径" : "完整路径（含内构）" };
}
