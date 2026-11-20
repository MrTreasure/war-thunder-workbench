import { traceContacts } from "./geometry.mjs";

// A geometric illustration of the source cone sections, NOT the native fragment
// generator or a damage solver. Counts are the unscaled preset reference counts.
export function fragmentDirections(sections, direction) {
  const length = Math.hypot(...direction);
  if (!Number.isFinite(length) || length <= 0) throw Error("Invalid fragment axis");
  const axis = direction.map((n) => n / length);
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  let side = cross(axis, Math.abs(axis[1]) > 0.9 ? [1,0,0] : [0,1,0]);
  const size = Math.hypot(...side);
  side = side.map((n) => n / size);
  const up = cross(side, axis);
  const rays = [];
  for (const [section, { angles, shatter }] of sections.entries()) {
    if (!Array.isArray(angles) || angles.length !== 2 || angles.some((v) => !Number.isFinite(v)) ||
        angles[0] < 0 || angles[1] > 90 || angles[0] > angles[1] ||
        !Number.isInteger(shatter.count) || shatter.count < 1 || shatter.count > 256 ||
        !Number.isFinite(shatter.distance) || shatter.distance <= 0 || shatter.distance > 20)
      throw Error("Invalid fragment section");
    const lo = Math.cos(angles[0] * Math.PI / 180), hi = Math.cos(angles[1] * Math.PI / 180);
    for (let i = 0; i < shatter.count; i++) {
      const cosine = lo + (hi - lo) * (i + 0.5) / shatter.count;
      const sine = Math.sqrt(Math.max(0, 1 - cosine*cosine));
      const phi = (i + section * 0.5) * Math.PI * (3 - Math.sqrt(5));
      rays.push({ section, range: shatter.distance,
        direction: axis.map((v, j) => v*cosine + sine*(side[j]*Math.cos(phi) + up[j]*Math.sin(phi))) });
    }
  }
  if (rays.length > 512) throw Error("Too many fragment samples");
  return rays;
}
export function fragmentSources(analysis, parts) {
  return analysis.layers.flatMap((layer, index) => {
    const part = parts[layer.node];
    return layer.penetrated && layer.exitContact && part && !part.internal &&
      part.damageResponse?.createSecondaryShatters === true
      ? [{ index, node: layer.node, point: layer.exitContact.point }] : [];
  });
}
export async function previewFragments({ analysis, shell, parts, nodes, direction, sourceIndex = null, cancelled = () => false, pause = () => new Promise((r) => setTimeout(r, 0)), progress = () => {} }) {
  const result = { kind: "preset-geometry-preview", nativeDamageVerified: false, rays: [], contacts: [], source: null, candidates: fragmentSources(analysis, parts) };
  const sections = shell.fragmentPreview?.sections;
  if (!sections?.length) return { ...result, reason: "missing-preset" };
  // The source gate is inherited from the original part/material definition.
  // A valid gate is necessary, not proof that the native random generator fires.
  const selected = sourceIndex === null ? result.candidates[0]
    : result.candidates.find((candidate) => candidate.index === sourceIndex);
  if (!selected) return { ...result, reason: sourceIndex === null ? "no-eligible-source" : "invalid-source" };
  const layer = analysis.layers[selected.index];
  const axisLength = Math.hypot(...direction), axis = direction.map((n) => n / axisLength);
  const origin = layer.exitContact.point.map((n, i) => n + axis[i] * 0.0001);
  result.source = { index: selected.index, node: layer.node, point: origin, preset: shell.fragmentPreview.preset };
  const rays = fragmentDirections(sections, direction), contacts = new Set();
  let slice = performance.now();
  for (const ray of rays) {
    if (cancelled()) return null;
    // Stop at the first geometry surface, including an unmapped surface. Do not
    // let an illustration travel through a plate merely because it lacks data.
    const hit = traceContacts(nodes, origin, ray.direction).find((h) => h.distance > 0.00001 && h.distance <= ray.range);
    const end = hit?.point ?? origin.map((v, i) => v + ray.direction[i] * ray.range);
    result.rays.push({ section: ray.section, start: origin, end, node: hit?.node ?? null });
    if (hit && parts[hit.node]?.internal) contacts.add(hit.node);
    if (performance.now() - slice >= 4) {
      progress(result.rays.length, rays.length);
      await pause();
      slice = performance.now();
    }
  }
  if (cancelled()) return null;
  result.contacts = [...contacts];
  return result;
}
