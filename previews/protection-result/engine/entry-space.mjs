import { traceContacts, contactIntervals } from '../geometry.mjs';

// A local geometric reconstruction, not native crew-compartment data. Closed
// body/turret physics envelopes bound the domain; exterior triangles form walls;
// actual internal geometry seeds connected cells. The gun envelope is excluded.
const step = 0.05;
const wall = 1, envelope = 2, inside = 4;
const pointKey = p => p.map(v => Math.round(v * 1e6)).join(',');
function closed(node) {
  const edges = new Map();
  let volume = 0;
  for (let i = 0; i < node.indices.length; i += 3) {
    const triangle = node.indices.slice(i, i + 3).map(index => node.vertices[index]);
    const points = triangle.map(pointKey), [p, q, r] = triangle;
    volume += p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
    for (let j = 0; j < 3; j++) {
      const a = points[j], b = points[(j + 1) % 3];
      if (a === b) return false;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const edge = edges.get(key) ?? { count: 0, winding: 0 };
      edge.count++; edge.winding += a < b ? 1 : -1; edges.set(key, edge);
    }
  }
  return edges.size > 0 && Math.abs(volume) > 1e-9 && [...edges.values()].every(edge => edge.count === 2 && edge.winding === 0);
}

function buildSpace(nodes, parts) {
  const shells = nodes.filter(n => n.enabled && /^cls_(?:body|turret)(?:_\d+)?$/.test(n.name) && !parts[n.name] && closed(n));
  if (!shells.length) return null;
  const low = [0, 1, 2].map(axis => Math.floor(Math.min(...shells.map(n => n.bounds[axis][0])) / step) * step - step);
  const sizes = [0, 1, 2].map(axis => Math.ceil((Math.max(...shells.map(n => n.bounds[axis][1])) - low[axis]) / step) + 1);
  const [nx, ny, nz] = sizes, total = nx * ny * nz;
  if (total > 2_000_000) return null;
  const cells = new Uint8Array(total), index = (x, y, z) => (z * ny + y) * nx + x;
  // Scan closed envelopes along X. Geometry is reused from the compiled solver.
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    const origin = [low[0] - step, low[1] + (y + 0.5) * step, low[2] + (z + 0.5) * step];
    for (const interval of contactIntervals(traceContacts(shells, origin, [1, 0, 0]))) {
      if (!interval.entry || !interval.exit) continue;
      const start = Math.max(0, Math.ceil((interval.entry.point[0] - low[0]) / step - 0.5));
      const end = Math.min(nx - 1, Math.floor((interval.exit.point[0] - low[0]) / step - 0.5));
      for (let x = start; x <= end; x++) cells[index(x, y, z)] |= envelope;
    }
  }
  // Conservative dominant-axis triangle rasterization. Thin plates remain
  // barriers even when thinner than a voxel; no nominal thickness is invented.
  for (const node of nodes) {
    if (!node.enabled || !(node.behavior & 1) || parts[node.name]?.internal || node.name.startsWith('cls_')) continue;
    const t = node.triangles;
    for (let i = 0; i < t.length; i += 12) {
      const a = [t[i], t[i + 1], t[i + 2]], b = a.map((v, axis) => v + t[i + 3 + axis]), c = a.map((v, axis) => v + t[i + 6 + axis]);
      const normal = [t[i + 9], t[i + 10], t[i + 11]];
      const dominant = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
      if (Math.abs(normal[dominant]) < 1e-10) continue;
      const u = (dominant + 1) % 3, v = (dominant + 2) % 3;
      const vertices = [a, b, c];
      const lower = [u, v].map(axis => Math.max(0, Math.floor((Math.min(...vertices.map(p => p[axis])) - low[axis]) / step)));
      const upper = [u, v].map(axis => Math.min(sizes[axis] - 1, Math.floor((Math.max(...vertices.map(p => p[axis])) - low[axis]) / step)));
      const orientation = Math.sign((b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]));
      const radius = step * 0.5 * (1 + Math.abs(normal[u] / normal[dominant]) + Math.abs(normal[v] / normal[dominant]));
      for (let j = lower[0]; j <= upper[0]; j++) for (let k = lower[1]; k <= upper[1]; k++) {
        const pu = low[u] + (j + 0.5) * step, pv = low[v] + (k + 0.5) * step;
        let intersects = true;
        for (let edge = 0; edge < 3; edge++) {
          const p = vertices[edge], q = vertices[(edge + 1) % 3], du = q[u] - p[u], dv = q[v] - p[v];
          if (orientation * (du * (pv - p[v]) - dv * (pu - p[u])) < -step * 0.5 * (Math.abs(du) + Math.abs(dv)) - 1e-8) { intersects = false; break; }
        }
        if (!intersects) continue;
        const depth = a[dominant] - (normal[u] * (pu - a[u]) + normal[v] * (pv - a[v])) / normal[dominant];
        const start = Math.max(0, Math.floor((depth - radius - low[dominant]) / step));
        const end = Math.min(sizes[dominant] - 1, Math.floor((depth + radius - low[dominant]) / step));
        for (let d = start; d <= end; d++) {
          const xyz = []; xyz[u] = j; xyz[v] = k; xyz[dominant] = d;
          const cell = index(...xyz);
          if (cells[cell] & envelope) cells[cell] |= wall;
        }
      }
    }
  }
  // Boundary rasterization alone leaves the middle of thick armor empty.
  // Fill verified solid entry/exit intervals so an overlapping internal vertex
  // cannot seed the interior of an armor block as usable vehicle space.
  const solids = nodes.filter(n => n.enabled && parts[n.name]?.contactMode === 'solid'
    && !parts[n.name].internal && !parts[n.name].kinetic.ignoreSolidDimension);
  if (solids.length) for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    const origin = [low[0] - step, low[1] + (y + 0.5) * step, low[2] + (z + 0.5) * step];
    for (const interval of contactIntervals(traceContacts(solids, origin, [1, 0, 0]))) {
      if (!interval.entry || !interval.exit) continue;
      const start = Math.max(0, Math.ceil((interval.entry.point[0] - low[0]) / step - 0.5));
      const end = Math.min(nx - 1, Math.floor((interval.exit.point[0] - low[0]) / step - 0.5));
      for (let x = start; x <= end; x++) if (cells[index(x, y, z)] & envelope) cells[index(x, y, z)] |= wall;
    }
  }
  const queue = new Int32Array(total), seeds = new Set(), visited = 8;
  function seed(point) {
    const xyz = point.map((value, axis) => Math.floor((value - low[axis]) / step));
    if (xyz.some((v, axis) => v < 0 || v >= sizes[axis])) return;
    const cell = index(...xyz);
    if (cells[cell] !== envelope) return;
    seeds.add(cell);
  }
  for (const node of nodes) if (node.enabled && (node.behavior & 1) && parts[node.name]?.internal && closed(node)) {
    // Only actual referenced geometry participates. A vertex mean is not
    // necessarily inside a concave module: validate a core with paired hits.
    const points = [...new Set(node.indices)].map(i => node.vertices[i]);
    const mid = [0, 1, 2].map(axis => (Math.min(...points.map(p => p[axis])) + Math.max(...points.map(p => p[axis]))) * 0.5);
    const origin = [Math.min(...points.map(p => p[0])) - step, mid[1], mid[2]];
    const intervals = contactIntervals(traceContacts([node], origin, [1, 0, 0])).filter(i => i.entry && i.exit);
    intervals.sort((a, b) => b.traversedMetres - a.traversedMetres);
    if (intervals[0]) seed(intervals[0].entry.point.map((v, axis) => (v + intervals[0].exit.point[axis]) * 0.5));
  }
  let connectedCells = 0;
  for (const start of seeds) {
    if (cells[start] & visited) continue;
    let head = 0, tail = 1, enclosed = true;
    queue[0] = start; cells[start] |= visited;
    while (head < tail) {
      const cell = queue[head++], x = cell % nx, y = Math.floor(cell / nx) % ny, z = Math.floor(cell / (nx * ny));
      for (const next of [x > 0 ? cell - 1 : -1, x + 1 < nx ? cell + 1 : -1,
        y > 0 ? cell - nx : -1, y + 1 < ny ? cell + nx : -1,
        z > 0 ? cell - nx * ny : -1, z + 1 < nz ? cell + nx * ny : -1]) {
        // A physics proxy boundary is not an armor wall. Components reaching
        // that boundary without actual armor closure remain unverified.
        if (next < 0 || !(cells[next] & envelope)) { enclosed = false; continue; }
        if (cells[next] & (wall | visited)) continue;
        cells[next] |= visited; queue[tail++] = next;
      }
    }
    if (!enclosed) continue;
    for (let i = 0; i < tail; i++) cells[queue[i]] |= inside;
    connectedCells += tail;
  }
  return connectedCells ? { low, sizes, cells, index, step, connectedCells, envelopes: shells.map(n => n.name) } : null;
}

function entryDistance(space, origin, direction) {
  let near = 0, far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const lo = space.low[axis], hi = lo + space.sizes[axis] * step;
    if (Math.abs(direction[axis]) < 1e-12) { if (origin[axis] < lo || origin[axis] >= hi) return null; }
    else {
      const a = (lo - origin[axis]) / direction[axis], b = (hi - origin[axis]) / direction[axis];
      near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
  }
  if (near > far) return null;
  const xyz = origin.map((v, axis) => Math.min(space.sizes[axis] - 1, Math.max(0, Math.floor((v + direction[axis] * (near + 1e-7) - space.low[axis]) / step))));
  const delta = direction.map(v => Math.abs(v) > 1e-12 ? step / Math.abs(v) : Infinity);
  const next = direction.map((v, axis) => Math.abs(v) > 1e-12
    ? (space.low[axis] + (xyz[axis] + (v > 0 ? 1 : 0)) * step - origin[axis]) / v : Infinity);
  while (near <= far && xyz.every((v, axis) => v >= 0 && v < space.sizes[axis])) {
    if (space.cells[space.index(...xyz)] & inside) return near;
    const crossing = Math.min(...next);
    for (let axis = 0; axis < 3; axis++) if (next[axis] <= crossing + 1e-10) { xyz[axis] += direction[axis] > 0 ? 1 : -1; next[axis] += delta[axis]; }
    near = crossing;
  }
  return null;
}

export function createEntrySpace(nodes, parts) {
  let space;
  const internalNodes = nodes.filter(node => node.enabled && parts[node.name]?.internal);
  const solidNodes = nodes.filter(node => node.enabled && !parts[node.name]?.internal
    && parts[node.name]?.contactMode === 'solid' && !parts[node.name].kinetic.ignoreSolidDimension);
  return {
    boundary(origin, direction) {
      if (space === undefined) space = buildSpace(nodes, parts);
      const length = Math.hypot(...direction);
      const unit = length > 0 ? direction.map(v => v / length) : direction;
      const voxelDistance = space && length > 0 ? entryDistance(space, origin, unit) : null;
      let materialIntervals;
      const internalDistance = traceContacts(internalNodes, origin, unit).find(hit => {
        if (hit.facing !== 'front') return false;
        // Actual internal contact remains evidence when coarse/proxy space
        // misses a narrow corridor. Exclude contacts embedded in real solid
        // armor using exact intervals, not the conservatively thick voxel wall.
        materialIntervals ??= contactIntervals(traceContacts(solidNodes, origin, unit));
        return !materialIntervals.some(i => i.entry && i.exit
          && hit.distance > i.entry.distance + 1e-5 && hit.distance < i.exit.distance - 1e-5);
      })?.distance ?? null;
      const distance = voxelDistance === null ? internalDistance : internalDistance === null ? voxelDistance : Math.min(voxelDistance, internalDistance);
      return { available: Boolean(space) || internalDistance !== null, distance,
        basis: space ? 'enclosed-connected-voxel-reconstruction' : 'internal-contact-only', stepM: space?.step ?? null };
    },
  };
}

