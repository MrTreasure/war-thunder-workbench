import { traceContacts } from '../geometry.mjs';
import { frontalDirection, frontalMapFrame, frontalMapOrigin, isRunningTrack, isRunningWheel, writeFrontalMapTexel, viewMapRay, writeViewMapTexel } from '../frontal-map.mjs';
import { ENGINE_SCHEMA, ENGINE_COORDINATES, OUTCOME_CODES, classifyProtection, requireCondition } from './contract.mjs';
import { armorPathVerdict } from './armor-verdict.mjs';
import { writeProtectionSurface } from '../protection-map-surface.mjs';
import { protectionMapMargin } from '../protection-map-margin.mjs';

const defaultPause = () => new Promise(resolve => setTimeout(resolve, 0));

// sample must preserve the complete projectile-section solver. The centre ray
// locates the first paintable surface only; it never supplies a cheaper verdict.
export async function* sampleProtectionMap({ frame, sample, cancelled = () => false, pause = defaultPause }) {
  const { width, height } = frame;
  requireCondition(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width * height <= 60000,
    'INVALID_GRID', 'Invalid protection map dimensions');
  if (frame.projection === 'view') {
    requireCondition(['inverseViewProjection', 'viewProjection'].every(k => Array.isArray(frame[k]) && frame[k].length === 16 && frame[k].every(Number.isFinite)) &&
      ['cameraPosition', 'forward'].every(k => Array.isArray(frame[k]) && frame[k].length === 3 && frame[k].every(Number.isFinite)) &&
      Number.isFinite(frame.depthRange) && frame.depthRange > 0, 'INVALID_GRID', 'Invalid view projection');
    requireCondition(!frame.viewRect || (Array.isArray(frame.viewRect) && frame.viewRect.length === 4
      && frame.viewRect.every(Number.isFinite) && frame.viewRect[0] >= 0 && frame.viewRect[1] >= 0
      && frame.viewRect[2] > 0 && frame.viewRect[3] > 0 && frame.viewRect[0] + frame.viewRect[2] <= 1.000001
      && frame.viewRect[1] + frame.viewRect[3] <= 1.000001), 'INVALID_GRID', 'Invalid view crop');
  }
  const texels = new Uint8Array(width * height * 4), surfaceTexels = new Uint8Array(texels.length), strides = [8, 4, 2, 1];
  // Separate exact texels from the expanding preview tiles. Cache even misses
  // and unknowns; preview writes must never become later exact sample results.
  const exact = new Uint8Array(width * height * 4), exactSurface = new Uint8Array(exact.length), sampled = new Uint8Array(width * height);
  const margins = new Float32Array(width * height).fill(NaN), exactMargins = new Float32Array(width * height).fill(NaN);
  const totals = strides.map(s => Math.ceil(width / s) * Math.ceil(height / s));
  const total = totals.reduce((a, b) => a + b, 0);
  let completed = 0, sliceStart = performance.now();
  for (const [pass, stride] of strides.entries()) {
    for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
      if (cancelled()) return;
      const sx = Math.min(x + Math.floor(stride / 2), width - 1), sy = Math.min(y + Math.floor(stride / 2), height - 1);
      const pixel = sy * width + sx, offset = pixel * 4;
      const cell = exact.subarray(offset, offset + 4);
      if (!sampled[pixel]) {
        const ray = frame.projection === 'view' ? viewMapRay(frame, sx, sy) : { origin: frontalMapOrigin(frame, sx, sy), direction: frontalDirection };
        const result = sample(ray.origin, ray.direction);
        if (result?.point) {
          const verdict = typeof result.verdict === 'number' ? result.verdict : OUTCOME_CODES[result.verdict];
          if (frame.projection === 'view') writeViewMapTexel(cell, 0, verdict, result.point, frame);
          else writeFrontalMapTexel(cell, 0, verdict, result.point[0], frame);
          writeProtectionSurface(exactSurface, offset, result.surfaceId, result.normal);
          if (Number.isFinite(result.margin)) exactMargins[pixel] = result.margin;
        }
        sampled[pixel] = 1;
      }
      for (let yy = y; yy < Math.min(y + stride, height); yy++) for (let xx = x; xx < Math.min(x + stride, width); xx++) {
        texels.set(cell, (yy * width + xx) * 4);
        surfaceTexels.set(exactSurface.subarray(offset, offset + 4), (yy * width + xx) * 4);
        margins[yy * width + xx] = exactMargins[pixel];
      }
      completed++;
      if (performance.now() - sliceStart > 8) {
        if (cancelled()) return;
        yield { row: 0, completed: height, frame, texels: texels.slice(), surfaceTexels: surfaceTexels.slice(), margins: margins.slice(), pass, stride, progress: completed / total, done: false };
        await pause();
        if (cancelled()) return;
        sliceStart = performance.now();
      }
    }
    if (cancelled()) return;
    yield { row: 0, completed: height, frame, texels: texels.slice(), surfaceTexels: surfaceTexels.slice(), margins: margins.slice(), pass, stride, progress: completed / total, done: stride === 1 };
    await pause();
    sliceStart = performance.now();
  }
}

export function createFrontalSampler({ bounds, nodes, parts, resolve, calculate, vehicleId, entrySpace }) {
  const surfaceIds = new Map(Object.keys(parts).sort().map((name, i) => [name, i + 1]));
  return async function* sampleFrontalMap({ ammoId, distanceM, frame: inputFrame, criterion = 'armor' }, options = {}) {
    requireCondition(['armor','path'].includes(criterion), 'INVALID_CRITERION', 'Unknown protection criterion');
    requireCondition(bounds?.every(([min, max]) => Number.isFinite(min) && Number.isFinite(max) && max > min), 'INVALID_GRID', 'Missing collision bounds');
    const frame = inputFrame ?? frontalMapFrame(bounds);
    const request = resolve({ schemaVersion: ENGINE_SCHEMA, coordinateSystem: ENGINE_COORDINATES,
      vehicleId, ammoId, distanceM, targetState: 'fresh',
      ray: { origin: frontalMapOrigin(frontalMapFrame(bounds), 0, 0), direction: frontalDirection } });
    yield* sampleProtectionMap({ frame, ...options, sample(origin, direction) {
      const unitDirection = direction.map(v => v / Math.hypot(...direction));
      const contacts = traceContacts(nodes, origin.map(Math.fround), unitDirection);
      const surface = contacts.find(hit => hit.facing === 'front' && parts[hit.node] && !parts[hit.node].internal);
      if (!surface || isRunningTrack(surface.node, parts[surface.node]) || isRunningWheel(surface.node)) return null;
      const analysis = calculate(request, direction, origin, contacts);
      const boundary = criterion === 'armor' ? entrySpace?.boundary(origin, unitDirection) : null;
      const verdict = criterion === 'armor' ? armorPathVerdict(analysis, parts, boundary) : classifyProtection(analysis, 'path');
      return { point: surface.point, normal: surface.normal, surfaceId: surfaceIds.get(surface.node),
        verdict, margin: protectionMapMargin(analysis, parts, criterion, boundary, verdict) };
    } });
  };
}
