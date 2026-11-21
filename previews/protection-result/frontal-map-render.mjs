import * as THREE from "three";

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
varying vec4 vFrontalSurface;
varying float vFrontalPaint;

vec3 frontalCell(ivec2 pixel, ivec2 size) {
  if (any(lessThan(pixel, ivec2(0))) || any(greaterThanEqual(pixel, size))) return vec3(0.0);
  return floor(texelFetch(frontalMapTexture, pixel, 0).rgb * 255.0 + 0.5);
}
float frontalSurfaceCoverage(vec3 cell, float verdict) {
  if (cell.r != verdict) return 0.0;
  float x = frontalMapDepth.x + frontalMapDepth.y * (cell.g * 256.0 + cell.b) / 65535.0;
  return 1.0 - smoothstep(frontalMapDepth.z * 0.72, frontalMapDepth.z, abs(vFrontalSurface.x - x));
}
vec3 applyFrontalTint(vec3 lit) {
  vec2 uv = vec2(-vFrontalSurface.z - frontalMapGrid.x, frontalMapGrid.y - vFrontalSurface.y) / frontalMapGrid.zw;
  if (vFrontalSurface.w <= 0.04 || any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return lit;
  ivec2 size = textureSize(frontalMapTexture, 0);
  // Interpolate coverage, never verdicts or depth. An unclassified texel stays
  // unpainted and neighboring classes cannot bleed across the boundary.
  vec2 pixel = uv * vec2(size) - 0.5;
  ivec2 base = ivec2(floor(pixel));
  vec2 f = fract(pixel);
  vec3 a = frontalCell(base, size);
  vec3 b = frontalCell(base + ivec2(1, 0), size);
  vec3 c = frontalCell(base + ivec2(0, 1), size);
  vec3 d = frontalCell(base + ivec2(1, 1), size);
  vec3 center = f.y < 0.5 ? (f.x < 0.5 ? a : b) : (f.x < 0.5 ? c : d);
  float verdict = center.r;
  if (verdict < 1.0 || verdict > 2.0) return lit;
  float depth = frontalSurfaceCoverage(center, verdict);
  if (depth <= 0.0) return lit;
  float coverage = mix(mix(frontalSurfaceCoverage(a, verdict), frontalSurfaceCoverage(b, verdict), f.x),
                       mix(frontalSurfaceCoverage(c, verdict), frontalSurfaceCoverage(d, verdict), f.x), f.y);
  float alpha = 0.91 * depth * smoothstep(0.37, 0.87, coverage) * smoothstep(0.04, 0.22, vFrontalSurface.w);
  float shade = smoothstep(0.12, 0.73, dot(lit, vec3(0.2126, 0.7152, 0.0722)));
  // Green anchors sampled from the confirmed game capture: #098e00 and #13eb00.
  vec3 tint = verdict == 1.0 ? mix(vec3(9, 142, 0), vec3(19, 235, 0), shade)
                            : mix(vec3(133, 28, 19), vec3(239, 49, 37), shade);
  return mix(lit, tint / 255.0, alpha);
}
`;

// Shared by the still and motion meshes. Tint the lit material so the native
// texture, normal map and shadows show through without a second geometry pass.
export function createFrontalMapDisplay() {
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    frontalMapEnabled: { value: false },
    frontalMapTexture: { value: blank },
    frontalMapGrid: { value: new THREE.Vector4() },
    frontalMapDepth: { value: new THREE.Vector3() },
  };
  return {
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
      const map = uniforms.frontalMapTexture;
      if (map.value.image.width !== frame.width || map.value.image.height !== frame.height) {
        if (map.value !== blank) map.value.dispose();
        map.value = new THREE.DataTexture(texels, frame.width, frame.height);
      } else map.value.image.data = texels;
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
