// Events contain physical positions/order, not animation timestamps or inferred
// HP damage. Experimental fragment contacts live in a separate event stream.
export function primaryEvents(analysis, parts) {
  const events = [];
  analysis.layers.forEach((layer, layerIndex) => {
    events.push({
      type: "armor-contact",
      sequence: events.length,
      layerIndex,
      partIds: layer.members.map((m) => m.node),
      position: [...layer.contact.point],
      distanceM: layer.contact.distance,
      penetrated: layer.penetrated,
      availableMm: layer.available,
      requiredMm: layer.required,
      remainingMm: layer.remaining,
      ricochetProbability: layer.ricochetProbability,
      basis: "conditional-straight-path",
    });
    for (const { node } of layer.members)
      if (parts[node]?.internal)
        events.push({
          type: "component-contact",
          sequence: events.length,
          layerIndex,
          partId: node,
          position: [...layer.contact.point],
          distanceM: layer.contact.distance,
          mechanism: "primary",
          damageState: "not-evaluated",
        });
  });
  events.push({
    type: "analysis-completed",
    sequence: events.length,
    outcome: analysis.status,
    reason: analysis.reason ?? null,
  });
  return events;
}
export function trajectory(analysis, first) {
  const last = analysis.layers.at(-1);
  const end = (last?.penetrated ? (last.exitContact ?? last.contact) : last?.contact) ?? first;
  return {
    entry: first ? [...first.point] : null,
    end: end ? [...end.point] : null,
    entryDistanceM: first?.distance ?? 0,
    endDistanceM: end?.distance ?? first?.distance ?? 0,
  };
}
export function fragmentEvents(preview, parts) {
  return preview.rays.flatMap((ray, index) =>
    parts[ray.node]?.internal
      ? [
          {
            type: "fragment-reference-contact",
            rayIndex: index,
            partId: ray.node,
            position: [...ray.end],
            basis: "geometric-illustration",
            damageState: "not-evaluated",
          },
        ]
      : [],
  );
}
