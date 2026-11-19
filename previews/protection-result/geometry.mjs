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
  return nodes.map((node) => {
    if (typeof node.name !== "string" || names.has(node.name)) throw Error("Invalid node identity");
    names.add(node.name);
    if (node.kind !== "Mesh" || node.indices.length % 3) throw Error("Unsupported geometry");
    const vertices = node.positions.map((point) => transformPoint(point, node.transform));
    const determinant = dot(node.transform[0], cross(node.transform[1], node.transform[2]));
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12)
      throw Error("Singular collision transform");
    if (!node.indices.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length))
      throw Error("Invalid triangle indices");
    return {
      name: node.name,
      behavior: node.behavior,
      vertices,
      indices: node.indices,
      normalOrientation: Math.sign(determinant),
    };
  });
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
    if (!(node.behavior & 1)) continue;
    for (let i = 0; i < node.indices.length; i += 3) {
      const [a, b, c] = node.indices.slice(i, i + 3).map((index) => node.vertices[index]);
      const e1 = subtract(b, a),
        e2 = subtract(c, a);
      const p = cross(ray, e2),
        determinant = dot(e1, p);
      if (Math.abs(determinant) < 1e-10) continue;
      const tvec = subtract(origin, a),
        u = dot(tvec, p) / determinant;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const q = cross(tvec, e1),
        v = dot(ray, q) / determinant;
      if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const distance = dot(e2, q) / determinant;
      if (distance < 0) continue;
      const rawNormal = cross(e1, e2),
        normalLength = Math.hypot(...rawNormal);
      // Match inverse-transpose transformation of the source local normal.
      // A reflected node reverses transformed triangle winding, not its outside.
      const normal = rawNormal.map((value) => (value / normalLength) * node.normalOrientation);
      hits.push({
        node: node.name,
        triangle: i / 3,
        distance,
        point: origin.map((value, j) => value + ray[j] * distance),
        normal,
        incidenceDegrees: (Math.acos(Math.min(1, Math.abs(dot(ray, normal)))) * 180) / Math.PI,
        facing: dot(ray, normal) < 0 ? "front" : "back",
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
