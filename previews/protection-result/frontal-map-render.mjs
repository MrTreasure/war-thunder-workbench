import * as THREE from "three";
import { protectionDepthFit, protectionDepthShader } from "./protection-map-depth.mjs";
import { frontalFenderMask, isUnpaintedProtectionPart, protectionDisplayTexels } from "./frontal-map-mask.mjs";
import { protectionSurfaceShader } from "./protection-map-surface.mjs";

const vertexFields = `attribute float frontalPaint;
attribute float frontalPartId;
varying vec3 vFrontalSurface;
varying float vFrontalPaint;
varying float vFrontalPartId;
uniform bool frontalMapEnabled;
`;
const vertexProjection = `#include <begin_vertex>
  vFrontalPaint = frontalPaint;
  vFrontalPartId = frontalPartId;
  {
    vFrontalSurface = (modelMatrix * vec4(position, 1.0)).xyz;
  }
`;
const fragmentFields = `uniform bool frontalMapEnabled;
uniform sampler2D frontalMapTexture;
uniform sampler2D protectionSurfaceTexture;
uniform bool protectionSurfaceAvailable;
uniform sampler2D protectionMarginTexture;
uniform bool protectionMarginAvailable;
uniform bool protectionShowBlocked;
uniform vec4 protectionViewRect;
uniform vec4 frontalMapGrid;
uniform vec3 frontalMapDepth;
uniform vec4 frontalBodyLip;
uniform bool protectionView;
uniform mat4 protectionProjection;
uniform vec3 protectionCamera;
uniform vec3 protectionForward;
uniform vec2 protectionDepthFit;
varying vec3 vFrontalSurface;
varying float vFrontalPaint;
varying float vFrontalPartId;

vec4 frontalCell(ivec2 pixel, ivec2 size) {
  if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))) return vec4(0.0);
  return floor(texelFetch(frontalMapTexture, pixel, 0) * 255.0 + 0.5);
}
${protectionDepthShader}
${protectionSurfaceShader}
vec4 protectionSurfaceCell(ivec2 pixel, ivec2 size) {
  if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))) return vec4(0.0);
  return floor(texelFetch(protectionSurfaceTexture, pixel, 0) * 255.0 + 0.5);
}
vec2 frontalSurfaceCoverage(vec4 cell, vec2 offset, vec2 gradient, float surfaceDepth) {
  if (cell.r < 1.0 || cell.r > 2.0) return vec2(0.0);
  float x = frontalMapDepth.x + frontalMapDepth.y * (cell.g * 256.0 + cell.b) / 65535.0;
  float depth = protectionView ? protectionViewDepthCoverage(surfaceDepth, x, offset, gradient)
    : 1.0 - smoothstep(frontalMapDepth.z * 0.72, frontalMapDepth.z, abs(surfaceDepth + dot(gradient, offset) - x));
  float weight = depth * cell.a / 255.0;
  return cell.r == 1.0 ? vec2(weight, 0.0) : vec2(0.0, weight);
}
// Feather toward the inside of a known region only. Unknown sample cells keep
// their original material, including at silhouettes and unverified areas.
float protectionKnownEdge(vec4 cell, vec2 offset, vec2 footprint) {
  if (cell.r >= 1.0 && cell.r <= 2.0) return 1.0;
  vec2 distanceToCell = max(abs(offset) - vec2(0.5), vec2(0.0)) / footprint;
  return smoothstep(0.0, 1.0, length(distanceToCell));
}
float protectionContourSample(vec4 cell, vec4 surface, vec4 centerSurface, vec2 coverage, float centerRed) {
  // Depth rejection must never turn a neighboring red/green fraction into a
  // new contour. Only samples on this SAME part and plane can move the edge.
  if (!protectionSurfaceAvailable || !protectionSameSurface(surface, centerSurface)
    || coverage.x + coverage.y < 0.5) return centerRed;
  return cell.r == 2.0 ? 1.0 : centerRed * float(cell.r != 1.0);
}
float protectionContourMargin(ivec2 pixel, ivec2 size, vec4 surface, vec4 centerSurface, vec2 coverage, float fallback) {
  if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))
    || !protectionSameSurface(surface, centerSurface) || coverage.x + coverage.y < 0.5) return fallback;
  float margin = texelFetch(protectionMarginTexture, pixel, 0).r;
  return isnan(margin) || isinf(margin) ? fallback : margin;
}
vec3 applyFrontalTint(vec3 lit) {
  vec3 pos = vFrontalSurface.xyz;
  vec2 uv = vec2(-pos.z - frontalMapGrid.x, frontalMapGrid.y - pos.y) / frontalMapGrid.zw;
  // Screen derivatives give the rasterized geometric plane, including for HD
  // meshes with smooth vertex normals. Their cross product is camera-facing;
  // gl_FrontFacing restores outward winding for double-sided back fragments.
  // Positions already contain the single native-to-viewer Z mirror.
  vec3 geometricNormal = normalize(cross(dFdx(pos), dFdy(pos))) * (gl_FrontFacing ? 1.0 : -1.0);
  float facing = protectionView ? dot(geometricNormal, normalize(protectionCamera - pos)) : geometricNormal.x;
  vec4 clip = protectionProjection * vec4(pos, 1.0);
  if (protectionView) {
    // The projection is constant per draw; defer visibility tests below.
    uv = vec2(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
    uv = (uv - protectionViewRect.xy) / protectionViewRect.zw;
  }
  ivec2 size = textureSize(frontalMapTexture, 0);
  vec2 pixel = uv * vec2(size) - 0.5;
  vec2 footprint = max(abs(dFdx(pixel)) + abs(dFdy(pixel)), vec2(0.0001));
  float surfaceDepth = protectionView ? dot(pos - protectionCamera, protectionForward) : pos.x;
  vec2 gradient = protectionLocalDepthGradient(dFdx(pixel), dFdy(pixel), dFdx(surfaceDepth), dFdy(surfaceDepth));
  if (!protectionView && vFrontalPaint > 1.5 && pos.x >= frontalBodyLip.x && pos.y >= frontalBodyLip.y && pos.y <= frontalBodyLip.z && abs(pos.z) >= frontalBodyLip.w) return lit;
  if (protectionView && clip.w <= 0.0) return lit;
  if (facing <= 0.0001 || any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return lit;
  ivec2 base = ivec2(floor(pixel));
  vec2 f = fract(pixel);
  vec4 ca = frontalCell(base, size);
  vec4 cb = frontalCell(base + ivec2(1, 0), size);
  vec4 cc = frontalCell(base + ivec2(0, 1), size);
  vec4 cd = frontalCell(base + ivec2(1, 1), size);
  vec4 sa = protectionSurfaceCell(base, size);
  vec4 sb = protectionSurfaceCell(base + ivec2(1, 0), size);
  vec4 sc = protectionSurfaceCell(base + ivec2(0, 1), size);
  vec4 sd = protectionSurfaceCell(base + ivec2(1, 1), size);
  vec4 center = f.y < 0.5 ? (f.x < 0.5 ? ca : cb) : (f.x < 0.5 ? cc : cd);
  // Never grow paint into unknowns, including masked tracks or unverified cells.
  if (center.r < 1.0 || center.r > 2.0) return lit;
  ivec2 centerPixel = ivec2(floor(pixel + 0.5));
  vec4 centerSurface = f.y < 0.5 ? (f.x < 0.5 ? sa : sb) : (f.x < 0.5 ? sc : sd);
  // A mapped visual must receive its own sampled FIRST surface, never a nearby
  // skirt, barrel or hull with similar depth/normal. ID zero denotes mixed or
  // unmapped geometry; all existing spatial checks still apply to that path.
  if (vFrontalPartId > 0.5 && (!protectionSurfaceAvailable
    || abs(centerSurface.r * 256.0 + centerSurface.g - vFrontalPartId) > 0.5)) return lit;
  vec2 centerCoverage = frontalSurfaceCoverage(center, vec2(centerPixel) - pixel, gradient, surfaceDepth);
  // Legacy observation-projection callers keep their strict nearest-depth gate.
  // Fixed-front coverage is reconstructed only from verified source planes.
  if (protectionView && centerCoverage.x + centerCoverage.y < 0.5) return lit;
  if (protectionSurfaceAvailable && (centerSurface.r * 256.0 + centerSurface.g < 1.0
    || dot(protectionSurfaceNormal(centerSurface), geometricNormal) < 0.5)) return lit;
  vec2 a = frontalSurfaceCoverage(ca, vec2(base) - pixel, gradient, surfaceDepth);
  vec2 b = frontalSurfaceCoverage(cb, vec2(base + ivec2(1, 0)) - pixel, gradient, surfaceDepth);
  vec2 c = frontalSurfaceCoverage(cc, vec2(base + ivec2(0, 1)) - pixel, gradient, surfaceDepth);
  vec2 d = frontalSurfaceCoverage(cd, vec2(base + ivec2(1, 1)) - pixel, gradient, surfaceDepth);
  if (protectionSurfaceAvailable) {
    if (!protectionSamePlane(ca, sa, center, centerSurface, vec2(base - centerPixel), size)) a = vec2(0.0);
    if (!protectionSamePlane(cb, sb, center, centerSurface, vec2(base + ivec2(1, 0) - centerPixel), size)) b = vec2(0.0);
    if (!protectionSamePlane(cc, sc, center, centerSurface, vec2(base + ivec2(0, 1) - centerPixel), size)) c = vec2(0.0);
    if (!protectionSamePlane(cd, sd, center, centerSurface, vec2(base + ivec2(1, 1) - centerPixel), size)) d = vec2(0.0);
  }
  vec2 coverage = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  float support = protectionSurfaceAvailable ? max(centerCoverage.x + centerCoverage.y, coverage.x + coverage.y)
    : centerCoverage.x + centerCoverage.y;
  if (support <= 0.0001) return lit;
  float centerRed = center.r == 2.0 ? 1.0 : 0.0;
  float ra = protectionContourSample(ca, sa, centerSurface, a, centerRed);
  float rb = protectionContourSample(cb, sb, centerSurface, b, centerRed);
  float rc = protectionContourSample(cc, sc, centerSurface, c, centerRed);
  float rd = protectionContourSample(cd, sd, centerSurface, d, centerRed);
  float redFraction = mix(mix(ra, rb, f.x), mix(rc, rd, f.x), f.y);
  float contourWidth = clamp(max(footprint.x, footprint.y) * 0.5, 0.001, 0.25);
  float redShare = smoothstep(0.5 - contourWidth, 0.5 + contourWidth, redFraction);
  if (protectionMarginAvailable && protectionSurfaceAvailable) {
    float centerMargin = texelFetch(protectionMarginTexture, centerPixel, 0).r;
    if (!isnan(centerMargin) && !isinf(centerMargin)) {
      float ma = protectionContourMargin(base, size, sa, centerSurface, a, centerMargin);
      float mb = protectionContourMargin(base + ivec2(1, 0), size, sb, centerSurface, b, centerMargin);
      float mc = protectionContourMargin(base + ivec2(0, 1), size, sc, centerSurface, c, centerMargin);
      float md = protectionContourMargin(base + ivec2(1, 1), size, sd, centerSurface, d, centerMargin);
      float margin = mix(mix(ma, mb, f.x), mix(mc, md, f.x), f.y);
      vec2 slope = vec2(mix(mb - ma, md - mc, f.y), mix(mc - ma, md - mb, f.x));
      // Analytic one-pixel footprint; no derivatives after data-dependent exits.
      float edge = max(0.0001, dot(abs(slope), footprint) * 0.5);
      redShare = 1.0 - smoothstep(-edge, edge, margin);
    }
  }
  float knownEdge = min(
    min(protectionKnownEdge(ca, vec2(base) - pixel, footprint), protectionKnownEdge(cb, vec2(base + ivec2(1, 0)) - pixel, footprint)),
    min(protectionKnownEdge(cc, vec2(base + ivec2(0, 1)) - pixel, footprint), protectionKnownEdge(cd, vec2(base + ivec2(1, 1)) - pixel, footprint)));
  float alpha = 0.88 * smoothstep(0.0, 0.65, support) * knownEdge;
  vec3 green = vec3(0.0, 1.0, 0.0), yellow = vec3(1.0, 0.91, 0.0), red = vec3(1.0, 0.09, 0.06);
  // Yellow is only the rendered threshold transition, not a new probability.
  vec3 tint = mix(green, yellow, clamp(redShare * 2.0, 0.0, 1.0));
  if (protectionShowBlocked) tint = mix(tint, red, clamp(redShare * 2.0 - 1.0, 0.0, 1.0));
  else alpha *= 1.0 - redShare;
  float detail = mix(0.82, 1.0, smoothstep(0.08, 0.65, dot(lit, vec3(0.2126, 0.7152, 0.0722))));
  return mix(lit, tint * detail, alpha);
}
`;

// Shared by the still and motion meshes. Tint the lit material so the native
// texture, normal map and shadows show through without a second geometry pass.
export function createFrontalMapDisplay(vehicleId, { exterior = false } = {}) {
  let excludedIds = new Set();
  const fenderMask = frontalFenderMask(vehicleId);
  const lip = fenderMask?.bodyLip;
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const blankMargin = new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType);
  blankMargin.needsUpdate = true;
  const uniforms = {
    protectionView: { value: false },
    protectionProjection: { value: new THREE.Matrix4() },
    protectionCamera: { value: new THREE.Vector3() },
    protectionDepthFit: { value: new THREE.Vector2(exterior ? protectionDepthFit.maxMetres : protectionDepthFit.baseMetres, protectionDepthFit.maxMetres) },
    protectionForward: { value: new THREE.Vector3() },
    frontalMapEnabled: { value: false },
    frontalMapTexture: { value: blank },
    protectionSurfaceTexture: { value: blank },
    protectionSurfaceAvailable: { value: false },
    protectionMarginTexture: { value: blankMargin },
    protectionMarginAvailable: { value: false },
    protectionShowBlocked: { value: false },
    protectionViewRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    frontalMapGrid: { value: new THREE.Vector4() },
    frontalMapDepth: { value: new THREE.Vector3() },
    frontalBodyLip: { value: lip ? new THREE.Vector4(lip.minX, lip.minY, lip.maxY, lip.minAbsZ) : new THREE.Vector4() },
  };
  return {
    fenderMask,
    patchMaterial(material) {
      // Collision-only callers have no visual part attribute. Give them a
      // deterministic mixed ID rather than inheriting a previous draw's value.
      material.defaultAttributeValues = { ...material.defaultAttributeValues, frontalPartId: [0] };
      const compile = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}:frontal-tint-part-identity-v8`;
      material.onBeforeCompile = (shader, renderer) => {
        compile(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = vertexFields + shader.vertexShader.replace("#include <begin_vertex>", vertexProjection);
        shader.fragmentShader = fragmentFields + shader.fragmentShader.replace("#include <colorspace_fragment>", `#include <colorspace_fragment>
          // The distribution view renders straight to the display target.
          if (frontalMapEnabled && vFrontalPaint > 0.5) gl_FragColor.rgb = applyFrontalTint(gl_FragColor.rgb);`);
      };
    },
    setVisible(on) { uniforms.frontalMapEnabled.value = on; },
    setBlockedVisible(on) { uniforms.protectionShowBlocked.value = Boolean(on); },
    setParts(parts = {}) {
      excludedIds = new Set(Object.keys(parts).sort().flatMap((name, index) => isUnpaintedProtectionPart(name, parts[name]) ? [index + 1] : []));
    },
    update(texels, frame, surfaceTexels, margins) {
      // Mask display opacity, including when an excluded first surface shares
      // a mixed HD mesh. Keep all verdict/depth bytes and solver buffers intact.
      const display = protectionDisplayTexels(texels, surfaceTexels, excludedIds);
      const map = uniforms.frontalMapTexture;
      if (map.value.image.width !== frame.width || map.value.image.height !== frame.height) {
        if (map.value !== blank) map.value.dispose();
        map.value = new THREE.DataTexture(display, frame.width, frame.height);
      } else map.value.image.data = display;
      map.value.needsUpdate = true;
      const surface = uniforms.protectionSurfaceTexture;
      const validSurface = surfaceTexels?.length === frame.width * frame.height * 4;
      uniforms.protectionSurfaceAvailable.value = Boolean(validSurface);
      if (validSurface) {
        if (surface.value.image.width !== frame.width || surface.value.image.height !== frame.height || surface.value === blank) {
          if (surface.value !== blank) surface.value.dispose();
          surface.value = new THREE.DataTexture(surfaceTexels, frame.width, frame.height);
        } else surface.value.image.data = surfaceTexels;
        surface.value.needsUpdate = true;
      }
      const margin = uniforms.protectionMarginTexture;
      const validMargins = margins instanceof Float32Array && margins.length === frame.width * frame.height;
      uniforms.protectionMarginAvailable.value = validMargins;
      if (validMargins) {
        if (margin.value === blankMargin || margin.value.image.width !== frame.width || margin.value.image.height !== frame.height) {
          if (margin.value !== blankMargin) margin.value.dispose();
          margin.value = new THREE.DataTexture(margins, frame.width, frame.height, THREE.RedFormat, THREE.FloatType);
        } else margin.value.image.data = margins;
        margin.value.needsUpdate = true;
      }
      const view = frame.projection === "view";
      uniforms.protectionView.value = view;
      if (view) {
        uniforms.protectionViewRect.value.fromArray(frame.viewRect ?? [0, 0, 1, 1]);
        uniforms.protectionProjection.value.fromArray(frame.viewProjection);
        uniforms.protectionCamera.value.fromArray(frame.cameraPosition);
        uniforms.protectionForward.value.fromArray(frame.forward);
        uniforms.frontalMapDepth.value.set(0, frame.depthRange, protectionDepthFit.baseMetres);
        return;
      }
      uniforms.frontalMapGrid.value.set(frame.minZ, frame.maxY, frame.width * frame.step, frame.height * frame.step);
      // Separate collision and render meshes can have slightly different surfaces.
      uniforms.frontalMapDepth.value.set(frame.minX, frame.maxX - frame.minX, Math.max(0.12, frame.step * 5));
    },
    dispose() {
      if (uniforms.frontalMapTexture.value !== blank) uniforms.frontalMapTexture.value.dispose();
      if (uniforms.protectionSurfaceTexture.value !== blank) uniforms.protectionSurfaceTexture.value.dispose();
      if (uniforms.protectionMarginTexture.value !== blankMargin) uniforms.protectionMarginTexture.value.dispose();
      blankMargin.dispose();
      blank.dispose();
    },
  };
}
