import * as THREE from "three";
import { cleanFrontalPaint, frontalFenderMask } from "./frontal-map-mask.mjs";

const vertexFields = `attribute float frontalPaint;
varying vec4 vFrontalSurface;
varying float vFrontalPaint;
uniform bool frontalMapEnabled;
`;
const vertexProjection = `#include <begin_vertex>
  vFrontalPaint = frontalPaint;
  if (frontalMapEnabled && frontalPaint > 0.5) {
    vFrontalSurface = vec4((modelMatrix * vec4(position, 1.0)).xyz, (modelMatrix * vec4(normal, 0.0)).x);
  }
`;
const fragmentFields = `uniform bool frontalMapEnabled;
uniform sampler2D frontalMapTexture;
uniform vec4 frontalMapGrid;
uniform vec3 frontalMapDepth;
uniform vec4 frontalBodyLip;
varying vec4 vFrontalSurface;
varying float vFrontalPaint;

vec4 frontalCell(ivec2 pixel, ivec2 size) {
  if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))) return vec4(0.0);
  return floor(texelFetch(frontalMapTexture, pixel, 0) * 255.0 + 0.5);
}
vec2 frontalSurfaceCoverage(vec4 cell) {
  if (cell.r < 1.0 || cell.r > 2.0) return vec2(0.0);
  float x = frontalMapDepth.x + frontalMapDepth.y * (cell.g * 256.0 + cell.b) / 65535.0;
  float depth = 1.0 - smoothstep(frontalMapDepth.z * 0.72, frontalMapDepth.z, abs(vFrontalSurface.x - x));
  // Enclosed specks carry a lighter tint from the surrounding class. R still
  // contains the original verdict, and depth matching applies to both classes.
  bool smoothed = cell.a < 255.0;
  float weight = depth * cell.a / 255.0;
  return (cell.r == 1.0) != smoothed ? vec2(weight, 0.0) : vec2(0.0, weight);
}
vec3 applyFrontalTint(vec3 lit) {
  vec3 pos = vFrontalSurface.xyz;
  if (vFrontalPaint > 1.5 && pos.x >= frontalBodyLip.x && pos.y >= frontalBodyLip.y && pos.y <= frontalBodyLip.z && abs(pos.z) >= frontalBodyLip.w) return lit;
  vec2 uv = vec2(-pos.z - frontalMapGrid.x, frontalMapGrid.y - pos.y) / frontalMapGrid.zw;
  if (vFrontalSurface.w <= 0.04 || any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return lit;
  ivec2 size = textureSize(frontalMapTexture, 0);
  vec2 pixel = uv * vec2(size) - 0.5;
  ivec2 base = ivec2(floor(pixel));
  vec2 f = fract(pixel);
  vec4 ca = frontalCell(base, size);
  vec4 cb = frontalCell(base + ivec2(1, 0), size);
  vec4 cc = frontalCell(base + ivec2(0, 1), size);
  vec4 cd = frontalCell(base + ivec2(1, 1), size);
  vec4 center = f.y < 0.5 ? (f.x < 0.5 ? ca : cb) : (f.x < 0.5 ? cc : cd);
  // Never grow paint into unknowns, including masked tracks or unverified cells.
  if (center.r < 1.0 || center.r > 2.0) return lit;
  vec2 a = frontalSurfaceCoverage(ca);
  vec2 b = frontalSurfaceCoverage(cb);
  vec2 c = frontalSurfaceCoverage(cc);
  vec2 d = frontalSurfaceCoverage(cd);
  vec2 nearest = f.y < 0.5 ? (f.x < 0.5 ? a : b) : (f.x < 0.5 ? c : d);
  vec2 coverage = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  float weight = coverage.x + coverage.y;
  float redShare = smoothstep(0.10, 0.90, coverage.y / max(weight, 0.0001));
  // Let agreeing, depth-matched neighbors carry the tint across render-mesh seams.
  // Lower opacity on a smoothed island leaves more of the base material visible.
  float centerWeight = dot(nearest, vec2(1.0));
  float opacity = max(smoothstep(0.12, 0.72, weight), centerWeight * 0.80);
  float alpha = 0.86 * opacity * smoothstep(0.04, 0.22, vFrontalSurface.w);
  float shade = smoothstep(0.10, 0.56, dot(lit, vec3(0.2126, 0.7152, 0.0722)));
  // Green anchors sampled from the confirmed game capture: #098e00 and #13eb00.
  vec3 green = mix(vec3(9, 142, 0), vec3(19, 235, 0), shade);
  vec3 red = mix(vec3(124, 32, 25), vec3(223, 52, 35), shade);
  return mix(lit, mix(green, red, redShare) / 255.0, alpha);
}
`;

// Shared by the still and motion meshes. Tint the lit material so the native
// texture, normal map and shadows show through without a second geometry pass.
export function createFrontalMapDisplay(vehicleId) {
  const fenderMask = frontalFenderMask(vehicleId);
  const lip = fenderMask?.bodyLip;
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    frontalMapEnabled: { value: false },
    frontalMapTexture: { value: blank },
    frontalMapGrid: { value: new THREE.Vector4() },
    frontalMapDepth: { value: new THREE.Vector3() },
    frontalBodyLip: { value: lip ? new THREE.Vector4(lip.minX, lip.minY, lip.maxY, lip.minAbsZ) : new THREE.Vector4() },
  };
  return {
    fenderMask,
    patchMaterial(material) {
      const compile = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}:frontal-tint`;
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
    update(texels, frame) {
      const display = cleanFrontalPaint(texels, frame, fenderMask?.displayCleanup);
      const map = uniforms.frontalMapTexture;
      if (map.value.image.width !== frame.width || map.value.image.height !== frame.height) {
        if (map.value !== blank) map.value.dispose();
        map.value = new THREE.DataTexture(display, frame.width, frame.height);
      } else map.value.image.data = display;
      map.value.needsUpdate = true;
      uniforms.frontalMapGrid.value.set(frame.minZ, frame.maxY, frame.width * frame.step, frame.height * frame.step);
      // Separate collision and render meshes can have slightly different surfaces.
      uniforms.frontalMapDepth.value.set(frame.minX, frame.maxX - frame.minX, Math.max(0.12, frame.step * 5));
    },
    dispose() {
      if (uniforms.frontalMapTexture.value !== blank) uniforms.frontalMapTexture.value.dispose();
      blank.dispose();
    },
  };
}
