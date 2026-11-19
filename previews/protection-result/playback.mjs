// Normalized demonstration time, deliberately independent of physical velocity.
export function playbackState(analysis, parts, progress) {
  const t = Math.max(0, Math.min(1, progress));
  const first = analysis.layers[0]?.contact.distance ?? 0;
  const last = analysis.layers.at(-1);
  const end = last?.penetrated ? (last.exitContact?.distance ?? last.contact.distance) : (last?.contact.distance ?? first);
  const pathProgress = Math.max(0, Math.min(1, (t - 0.2) / 0.65));
  const distance = first + (end - first) * pathProgress;
  const reached = t < 0.2 ? [] : analysis.layers.filter((l) => l.contact.distance <= distance + 1e-7);
  return { progress: t, pathProgress, distance, reached,
    internals: [...new Set(reached.flatMap((l) => l.members.map((m) => m.node)).filter((n) => parts[n]?.internal))] };
}
