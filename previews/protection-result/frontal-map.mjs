// Original vehicle coordinates: +X faces forward, +Y is up. The viewer mirrors Z.
export const frontalDirection = Object.freeze([-1, 0, 0]);

// Running track meshes have dedicated side names. Keep spare links and
// plates paintable; those are separate nodes even when they reuse a texture.
export function isRunningTrack(name, part) {
  return part?.group === "tracks" || /^tracks?_[lr](?:_(?:dm|[0-9]+))*$/i.test(name);
}

export function isRunningWheel(name) {
  return /^wheel_[lr]_(?:[0-9]+|top(?:_[0-9]+)?|drive|front|back|rear|idler)(?:_dm)?$/i.test(name);
}

export function frontalMapFrame(bounds) {
  const [[minX, maxX], [lowY, highY], [lowZ, highZ]] = bounds;
  const spanY = highY - lowY, spanZ = highZ - lowZ;
  const step = Math.max(Math.sqrt((spanY * spanZ) / 17600), spanY / 232, spanZ / 232, 0.008);
  const width = Math.ceil(spanZ / step) + 4, height = Math.ceil(spanY / step) + 4;
  return {
    width, height, step, minX, maxX, startX: maxX + 1,
    minZ: (lowZ + highZ - width * step) / 2,
    maxY: (lowY + highY + height * step) / 2,
  };
}

export function frontalMapOrigin(frame, x, y) {
  return [frame.startX, frame.maxY - (y + 0.5) * frame.step, frame.minZ + (x + 0.5) * frame.step];
}

// One nearest-sampled RGBA texel: verdict code, two depth bytes, and a validity byte.
export function writeFrontalMapTexel(texels, offset, verdict, surfaceX, frame) {
  if (!verdict || !Number.isFinite(surfaceX)) return;
  const depth = Math.round(65535 * Math.max(0, Math.min(1, (surfaceX - frame.minX) / (frame.maxX - frame.minX))));
  texels[offset] = verdict;
  texels[offset + 1] = depth >> 8;
  texels[offset + 2] = depth & 255;
  texels[offset + 3] = 255;
}

// Matrices use Three's column-major viewer coordinates. Mirror Z exactly once
// at the solver boundary; the renderer projects its unchanged world positions.
function transform(matrix, x, y, z) {
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  return [0, 1, 2].map(i => (matrix[i] * x + matrix[i + 4] * y + matrix[i + 8] * z + matrix[i + 12]) / w);
}
export function viewMapRay(frame, x, y) {
  const [u, v, width, height] = frame.viewRect ?? [0, 0, 1, 1];
  const nx = (u + (x + 0.5) / frame.width * width) * 2 - 1, ny = 1 - (v + (y + 0.5) / frame.height * height) * 2;
  const near = transform(frame.inverseViewProjection, nx, ny, -1);
  const far = transform(frame.inverseViewProjection, nx, ny, 1);
  const direction = far.map((v, i) => v - near[i]), length = Math.hypot(...direction);
  return { origin: [near[0], near[1], -near[2]], direction: [direction[0] / length, direction[1] / length, -direction[2] / length] };
}
export function writeViewMapTexel(texels, offset, verdict, point, frame) {
  if (!verdict || !point.every(Number.isFinite)) return;
  const viewer = [point[0], point[1], -point[2]];
  const depth = viewer.reduce((sum, v, i) => sum + (v - frame.cameraPosition[i]) * frame.forward[i], 0);
  if (depth < 0 || depth > frame.depthRange) return;
  const encoded = Math.round(65535 * depth / frame.depthRange);
  texels.set([verdict, encoded >> 8, encoded & 255, 255], offset);
}
