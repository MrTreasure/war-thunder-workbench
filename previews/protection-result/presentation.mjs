export const verdictColors = {
  penetrated: 0x54ff35,
  stopped: 0xff5145,
  unknown: 0xb7c2cf,
  miss: 0xb7c2cf,
};
export function visualVerdict(analysis, criterion = "entry") {
  if (criterion === "entry" && analysis.layers.length)
    return analysis.layers[0].penetrated ? "penetrated" : "stopped";
  if (analysis.status === "path-penetrated") return "penetrated";
  if (analysis.status === "stopped") return "stopped";
  return analysis.status === "miss" ? "miss" : "unknown";
}
export function intersectedInternals(analysis, parts) {
  return [
    ...new Set(
      analysis.layers
        .flatMap((layer) => layer.members.map((m) => m.node))
        .filter((name) => parts[name]?.internal),
    ),
  ];
}
