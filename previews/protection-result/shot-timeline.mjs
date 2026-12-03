// Presentation contract: all points/distances stay in engine coordinates/metres.
// Times are normalized slow-motion illustration times, NEVER physical timestamps.
// sources[].index and rays[].sourceIndex identify the source layer. Each ray may
// carry contacts [{node, point, distance}] (distance measured from ray.start).
// Legacy ray.node denotes its endpoint; unmapped aggregate contacts are delayed
// until all rays finish. No collision queries, HP writes or effect inference.
// damage.reflection supplies the complete reflected segment; absent means none.
// damage.events supply HP deltas/effects; display snapshots are independent of
// authoritative damage.parts. Ordering by arrival applies recorded HP deltas,
// since engine traversal order need not equal illustrative arrival order.
const clamp = (n) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const length = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
export function createShotTimeline(result) {
  const trajectory = result.trajectory;
  const entry = trajectory.entry ?? result.first?.point ?? [0, 0, 0];
  const end = trajectory.end ?? entry;
  const axis = end.map((v, i) => v - entry[i]);
  const squared = axis.reduce((sum, v) => sum + v * v, 0);
  const fractionAt = (point) => squared > 1e-12
    ? clamp(point.reduce((sum, v, i) => sum + (v - entry[i]) * axis[i], 0) / squared) : 0;
  const firstDistance = trajectory.entryDistanceM ?? 0;
  const span = Math.max(0, (trajectory.endDistanceM ?? firstDistance) - firstDistance);
  const primaryTime = (distance) => 0.2 + 0.65 * (span > 1e-12 ? clamp((distance - firstDistance) / span) : 0);
  const fragments = result.fragments ?? {};
  const sources = fragments.sources ?? (fragments.source ? [fragments.source] : []);
  const rawRays = fragments.rays ?? [];
  const maxLength = Math.max(1, ...rawRays.map((r) => length(r.start, r.end)));
  const rays = rawRays.map((ray) => {
    const source = sources.find((s) => s.index === ray.sourceIndex)
      ?? (sources.length === 1 ? sources[0] : null);
    const sourceLayer = result.analysis?.layers?.[source?.index];
    const startTime = sourceLayer?.exitContact && Number.isFinite(sourceLayer.exitContact.distance)
      ? primaryTime(sourceLayer.exitContact.distance)
      : 0.2 + 0.65 * fractionAt(source?.point ?? ray.start);
    const distance = length(ray.start, ray.end);
    const duration = Math.max(0.015, 0.3 * distance / maxLength);
    const contacts = ray.contacts ?? (ray.node ? [{ node: ray.node, point: ray.end }] : []);
    return {
      start: ray.start, end: ray.end, startTime, endTime: startTime + duration,
      contacts: contacts.flatMap((contact) => {
        const at = Number.isFinite(contact.distance) ? contact.distance
          : contact.point ? length(ray.start, contact.point) : distance;
        if (!contact.node || at < 0 || at > distance + 1e-5) return [];
        return [{ node: contact.node, time: startTime + duration * (distance > 0 ? clamp(at / distance) : 1) }];
      }),
    };
  });
  // Fit late sources and their complete propagation without an end-of-replay pop.
  const reflection = result.damage?.reflection;
  const reflectionStart = primaryTime(trajectory.endDistanceM ?? firstDistance);
  const rawEnd = Math.max(0.85, reflection ? reflectionStart + 0.25 : 0, ...rays.map((r) => r.endTime));
  const scale = Math.min(1, 0.78 / (rawEnd - 0.2));
  const fit = (time) => 0.2 + (time - 0.2) * scale;
  for (const ray of rays) {
    ray.startTime = fit(ray.startTime);
    ray.endTime = fit(ray.endTime);
    ray.contacts.forEach((contact) => { contact.time = fit(contact.time); });
  }
  const mapped = new Set(rays.flatMap((ray) => ray.contacts.map((c) => c.node)));
  const fallbackContacts = (fragments.contacts ?? []).filter((node) => !mapped.has(node));
  const timeline = {
    rays, primaryEnd: fit(reflection ? reflectionStart : 0.85), primaryTime: (distance) => fit(primaryTime(distance)),
    fragmentEnd: Math.max(0.2, ...rays.map((r) => r.endTime)), fallbackContacts,
    reflection: reflection ? { ...reflection, startTime: fit(reflectionStart), endTime: fit(reflectionStart + 0.25) } : null,
  };
  const contactTime = (event) => {
    if (event.mechanism === "fragment") {
      const ray = rays[event.rayIndex];
      if (ray) {
        const at = Number.isFinite(event.distance) ? event.distance
          : event.position ? length(ray.start, event.position) : null;
        if (at !== null) return ray.startTime + (ray.endTime - ray.startTime) * clamp(at / Math.max(1e-12, length(ray.start, ray.end)));
        return ray.contacts.find((c) => c.node === event.partId)?.time ?? ray.endTime;
      }
      const times = rays.flatMap((ray) => ray.contacts.filter((c) => c.node === event.partId).map((c) => c.time));
      return times.length ? Math.max(...times) : timeline.fragmentEnd;
    }
    if (Number.isFinite(event.distance)) return timeline.primaryTime(event.distance);
    const contact = (result.events ?? []).find((e) => e.partId === event.partId && Number.isFinite(e.distanceM));
    return contact ? timeline.primaryTime(contact.distanceM) : timeline.primaryEnd;
  };
  const events = (result.damage?.events ?? []).map((event) => ({ event, time: contactTime(event) }));
  timeline.effects = events.filter(({ event }) => ["fire", "ammo-explosion", "component-explosion"].includes(event.type) && event.position)
    .map(({ event, time }) => ({ type: event.type, position: event.position, time, endTime: Math.min(1, time + 0.16) }));
  // Legacy changes have totals, not individual hit times: apply the total only
  // at the last known relevant contact. Never invent intermediate damage.
  const covered = new Set(events.filter(({ event }) => event.type === "part-damage").map(({ event }) => event.partId));
  for (const change of result.damage?.changes ?? []) {
    if (covered.has(change.id)) continue;
    const times = [];
    if (change.mechanisms?.includes("primary")) times.push(contactTime({ partId: change.id, mechanism: "primary" }));
    if (change.mechanisms?.includes("fragment")) times.push(contactTime({ partId: change.id, mechanism: "fragment" }));
    events.push({ time: times.length ? Math.max(...times) : timeline.primaryEnd,
      event: { type: "part-damage", partId: change.id, before: change.before, after: change.after } });
  }
  let parts = result.damage?.beforeParts ?? result.damage?.parts ?? null;
  timeline.damageFrames = [{ time: 0, parts }];
  if (result.damage?.beforeParts) {
    for (const { event, time } of events.sort((a, b) => a.time - b.time)) {
      const part = parts[event.partId];
      if (!part) continue;
      let next = null;
      if (event.type === "part-damage" && Number.isFinite(event.before) && Number.isFinite(event.after)) {
        const units = Math.max(0, (part.healthUnits ?? part.fraction * 65535) - Math.max(0, event.before - event.after));
        next = { ...part, healthUnits: units, fraction: units / 65535,
          hp: part.maxHp === undefined ? part.hp : part.maxHp * units / 65535,
          status: units === 0 ? (result.damage.parts?.[event.partId]?.status ?? "destroyed") : units < 65535 ? "damaged" : "intact" };
      } else if (event.type === "fire") next = { ...part, fire: true };
      else if (event.type === "ammo-explosion" || event.type === "component-explosion") next = { ...part, exploded: true };
      if (!next) continue;
      parts = { ...parts, [event.partId]: next };
      timeline.damageFrames.push({ time, parts });
    }
    // Unrepresented fields always reconcile to the supplied final snapshot.
    if (result.damage.parts) timeline.damageFrames.push({ time: 1, parts: result.damage.parts });
  }
  return timeline;
}

export function shotTimelineState(timeline, progress) {
  const t = clamp(progress);
  const fragmentProgress = timeline.rays.map((ray) => clamp((t - ray.startTime) / (ray.endTime - ray.startTime)));
  const contacts = timeline.rays.flatMap((ray) => ray.contacts.filter((c) => t + 1e-9 >= c.time).map((c) => c.node));
  if (t >= timeline.fragmentEnd && timeline.rays.length) contacts.push(...timeline.fallbackContacts);
  let damageFrame = 0;
  while (damageFrame + 1 < timeline.damageFrames.length && timeline.damageFrames[damageFrame + 1].time <= t + 1e-9) damageFrame++;
  return {
    progress: t,
    pathProgress: timeline.primaryEnd <= 0.2 ? (t >= 0.2 ? 1 : 0) : clamp((t - 0.2) / (timeline.primaryEnd - 0.2)),
    reflectionProgress: timeline.reflection ? clamp((t - timeline.reflection.startTime) / (timeline.reflection.endTime - timeline.reflection.startTime)) : 0,
    damageFrame,
    displayDamageParts: timeline.damageFrames[damageFrame].parts,
    effects: timeline.effects.map((effect) => ({ ...effect, progress: clamp((t - effect.time) / (effect.endTime - effect.time)), active: t >= effect.time && t < effect.endTime })),
    fragmentProgress,
    fragmentContacts: [...new Set(contacts)],
    fragmentContactTiming: timeline.fallbackContacts.length ? "aggregate-fallback" : "per-ray",
  };
}
