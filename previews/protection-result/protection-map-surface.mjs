// First-contact identity and octahedral outward normal, separate from verdicts.
// This buffer constrains display filtering; it does not change any shot result.
import { protectionDepthFit } from './protection-map-depth.mjs';

export function writeProtectionSurface(bytes, offset, id, normal) {
  if (!Number.isInteger(id) || id < 1 || id > 65535 || !normal?.every(Number.isFinite)) return;
  const length = normal.reduce((sum, v) => sum + Math.abs(v), 0);
  if (!length) return;
  let [x, y, z] = normal.map(v => v / length);
  if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
  bytes.set([id >> 8, id & 255, Math.round((x * 0.5 + 0.5) * 255), Math.round((y * 0.5 + 0.5) * 255)], offset);
}

export function readProtectionSurface(bytes, offset = 0) {
  let x = bytes[offset + 2] / 255 * 2 - 1, y = bytes[offset + 3] / 255 * 2 - 1;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
  const length = Math.hypot(x, y, z);
  return { id: bytes[offset] * 256 + bytes[offset + 1], normal: [x / length, y / length, z / length] };
}

// CPU reference for source-plane checks. Separate parallel faces of the same
// node must not fill each other's coverage, even if both fit the HD envelope.
export function protectionCellsSharePlane({ surface, centerSurface, depth, centerDepth, offset, steps, depthRange }) {
  const a = readProtectionSurface(surface), b = readProtectionSurface(centerSurface);
  if (!a.id || a.id !== b.id || a.normal.reduce((sum, v, i) => sum + v * b.normal[i], 0) < 0.9659 || Math.abs(b.normal[0]) < 1e-6) return false;
  const slope = [-b.normal[2] / b.normal[0] * steps[0], b.normal[1] / b.normal[0] * steps[1]];
  return Math.abs(depth - centerDepth - slope[0] * offset[0] - slope[1] * offset[1])
    <= protectionDepthFit.baseMetres + 2 * depthRange / 65535;
}

export const protectionSurfaceShader = `
vec3 protectionSurfaceNormal(vec4 surface) {
  vec2 xy = surface.ba / 255.0 * 2.0 - 1.0;
  vec3 n = vec3(xy, 1.0 - abs(xy.x) - abs(xy.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  // Solver coordinates to the viewer: exactly one Z mirror.
  return normalize(n * vec3(1.0, 1.0, -1.0));
}
bool protectionSameSurface(vec4 a, vec4 b) {
  return a.r * 256.0 + a.g > 0.0 && all(equal(a.rg, b.rg))
    && dot(protectionSurfaceNormal(a), protectionSurfaceNormal(b)) >= 0.9659;
}
bool protectionSamePlane(vec4 cell, vec4 surface, vec4 center, vec4 centerSurface, vec2 offset, ivec2 size) {
  if (cell.r < 1.0 || cell.r > 2.0 || !protectionSameSurface(surface, centerSurface)) return false;
  if (protectionView) return true;
  vec3 n = protectionSurfaceNormal(centerSurface);
  if (abs(n.x) < 1e-6) return false;
  vec2 texelSteps = frontalMapGrid.zw / vec2(size);
  vec2 slope = vec2(n.z, n.y) / n.x * texelSteps;
  float depth = frontalMapDepth.y * (cell.g * 256.0 + cell.b - center.g * 256.0 - center.b) / 65535.0;
  return abs(depth - dot(slope, offset)) <= ${protectionDepthFit.baseMetres} + 2.0 * frontalMapDepth.y / 65535.0;
}
`;
