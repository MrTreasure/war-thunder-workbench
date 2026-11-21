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
