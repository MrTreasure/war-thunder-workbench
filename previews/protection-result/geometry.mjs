// Geometry only: contact does not establish penetration or damage.
const subtract = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
// wt-unpack vehicle.rs::right_handed mirrors original Dagor Z for glTF.
// Keep tracing in original coordinates; mirror incoming and outgoing vectors once.
export function mirrorZ(value) {
  vector(value);
  return [value[0], value[1], -value[2]];
}
function vector(value) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
    throw Error("Invalid vector");
}
export function transformPoint(point, matrix) {
  vector(point);
  if (!Array.isArray(matrix) || matrix.length !== 4) throw Error("Invalid transform");
  matrix.forEach(vector);
  return [0, 1, 2].map(
    (i) =>
      matrix[0][i] * point[0] + matrix[1][i] * point[1] + matrix[2][i] * point[2] + matrix[3][i],
  );
}
export function compileCollision(nodes) {
  const names = new Set();
  const compiled = nodes.map((node) => {
    if (typeof node.name !== "string" || names.has(node.name)) throw Error("Invalid node identity");
    names.add(node.name);
    if (node.kind !== "Mesh" || node.indices.length % 3) throw Error("Unsupported geometry");
    const vertices = node.positions.map((point) => transformPoint(point, node.transform));
    const determinant = dot(node.transform[0], cross(node.transform[1], node.transform[2]));
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12)
      throw Error("Singular collision transform");
    if (!node.indices.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length))
      throw Error("Invalid triangle indices");
    const triangles = new Float64Array((node.indices.length / 3) * 12);
    for (let i = 0; i < node.indices.length; i += 3) {
      const a = vertices[node.indices[i]],
        b = vertices[node.indices[i + 1]],
        c = vertices[node.indices[i + 2]];
      const e1 = subtract(b, a),
        e2 = subtract(c, a),
        n = cross(e1, e2),
        length = Math.hypot(...n);
      triangles.set(
        [...a, ...e1, ...e2, ...n.map((v) => (length ? (v / length) * Math.sign(determinant) : 0))],
        i * 4,
      );
    }
    return {
      triangles,
      name: node.name,
      enabled: node.enabled !== false,
      behavior: node.behavior,
      vertices,
      indices: node.indices,
      normalOrientation: Math.sign(determinant),
      bounds: [0, 1, 2].map((axis) => [
        Math.min(...vertices.map((v) => v[axis])),
        Math.max(...vertices.map((v) => v[axis])),
      ]),
    };
  });
  const active = compiled.filter((node) => node.enabled !== false && node.behavior & 1);
  compiled.worldBounds = active.length
    ? [0, 1, 2].map((axis) => [
        Math.min(...active.map((n) => n.bounds[axis][0])),
        Math.max(...active.map((n) => n.bounds[axis][1])),
      ])
    : null;
  return compiled;
}
export function rayMayHitModel(nodes, origin, direction, margin = 0) {
  if (nodes.worldBounds === undefined) return true;
  if (nodes.worldBounds === null) return false;
  let near = 0,
    far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const [lo, hi] = nodes.worldBounds[axis];
    if (Math.abs(direction[axis]) < 1e-15) {
      if (origin[axis] < lo - margin || origin[axis] > hi + margin) return false;
    } else {
      const a = (lo - margin - origin[axis]) / direction[axis],
        b = (hi + margin - origin[axis]) / direction[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
  }
  return near <= far;
}

// Geometric intervals only. Whether the game treats a node as solid is a
// separate damage-model flag and must not be inferred from closed geometry.
export function contactIntervals(contacts) {
  const byNode = new Map();
  for (const contact of contacts) {
    const list = byNode.get(contact.node) ?? [];
    list.push(contact);
    byNode.set(contact.node, list);
  }
  const result = [];
  for (const [node, list] of byNode) {
    list.sort((a, b) => a.distance - b.distance);
    let entry = null;
    for (const contact of list) {
      if (contact.facing === "front") {
        if (entry)
          result.push({ node, entry, exit: null, traversedMetres: null, reason: "multiple-entry" });
        entry = contact;
      } else if (contact.facing === "back") {
        if (entry)
          result.push({
            node,
            entry,
            exit: contact,
            traversedMetres: contact.distance - entry.distance,
            reason: null,
          });
        else
          result.push({
            node,
            entry: null,
            exit: contact,
            traversedMetres: null,
            reason: "missing-entry",
          });
        entry = null;
      } else throw Error("Unknown surface orientation");
    }
    if (entry)
      result.push({ node, entry, exit: null, traversedMetres: null, reason: "missing-exit" });
  }
  return result.sort((a, b) => (a.entry ?? a.exit).distance - (b.entry ?? b.exit).distance);
}
export function traceContacts(nodes, origin, direction) {
  vector(origin);
  vector(direction);
  const length = Math.hypot(...direction);
  if (length < 1e-12) throw Error("Zero ray direction");
  const ray = direction.map((v) => v / length);
  const hits = [];
  for (const node of nodes) {
    if (node.enabled === false || !(node.behavior & 1)) continue;
    let near = 0,
      far = Infinity;
    if (node.bounds)
      for (let axis = 0; axis < 3; axis++) {
        const [minimum, maximum] = node.bounds[axis];
        if (Math.abs(ray[axis]) < 1e-15) {
          if (origin[axis] < minimum - 1e-8 || origin[axis] > maximum + 1e-8) far = -1;
        } else {
          const a = (minimum - 1e-8 - origin[axis]) / ray[axis];
          const b = (maximum + 1e-8 - origin[axis]) / ray[axis];
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
      }
    if (near > far) continue;
    const t = node.triangles;
    for (let i = 0; i < t.length; i += 12) {
      const px = ray[1] * t[i + 8] - ray[2] * t[i + 7];
      const py = ray[2] * t[i + 6] - ray[0] * t[i + 8];
      const pz = ray[0] * t[i + 7] - ray[1] * t[i + 6];
      const determinant = t[i + 3] * px + t[i + 4] * py + t[i + 5] * pz;
      if (Math.abs(determinant) < 1e-10) continue;
      const tx = origin[0] - t[i],
        ty = origin[1] - t[i + 1],
        tz = origin[2] - t[i + 2];
      const u = (tx * px + ty * py + tz * pz) / determinant;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const qx = ty * t[i + 5] - tz * t[i + 4],
        qy = tz * t[i + 3] - tx * t[i + 5],
        qz = tx * t[i + 4] - ty * t[i + 3];
      const v = (ray[0] * qx + ray[1] * qy + ray[2] * qz) / determinant;
      if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const distance = (t[i + 6] * qx + t[i + 7] * qy + t[i + 8] * qz) / determinant;
      if (distance < 0) continue;
      const normal = [t[i + 9], t[i + 10], t[i + 11]],
        cosine = dot(ray, normal);
      hits.push({
        node: node.name,
        triangle: i / 12,
        distance,
        point: origin.map((value, j) => value + ray[j] * distance),
        normal,
        incidenceDegrees: (Math.acos(Math.min(1, Math.abs(cosine))) * 180) / Math.PI,
        facing: cosine < 0 ? "front" : "back",
      });
    }
  }

  hits.sort(
    (a, b) => a.distance - b.distance || a.node.localeCompare(b.node) || a.triangle - b.triangle,
  );
  // Adjacent triangles can share an edge. Keep separate surfaces of the same node.
  const last = new Map();
  return hits.filter((hit) => {
    const previous = last.get(hit.node);
    if (previous !== undefined && Math.abs(previous - hit.distance) < 1e-7) return false;
    last.set(hit.node, hit.distance);
    return true;
  });
}
