// Use the separate native UV layout for paint and occlusion on verified exteriors.
// The 88A also has its own garage lighting calibration.
export const liveLayerVehicle = "cn_ztz_88a";
export const usesLiveNativeLayers = vehicle => vehicle === liveLayerVehicle || vehicle === "ussr_t_80ud";

export function applyNativeLayers(material, camouflage, occlusion) {
  if (!camouflage && !occlusion) return;
  // Keep the textures on the material so model disposal sees them.
  material.nativeCamouflageMap = camouflage;
  material.nativeOcclusionMap = occlusion;
  material.customProgramCacheKey = () => `wt-native-layers:${+Boolean(camouflage)}:${+Boolean(occlusion)}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 nativeLayerUv;
      attribute float nativeLayerWeight;
      varying vec3 vNativeLayer;
      ${shader.vertexShader}`.replace("#include <uv_vertex>", `#include <uv_vertex>
        vNativeLayer = vec3(nativeLayerUv, nativeLayerWeight);`);
    shader.fragmentShader = `varying vec3 vNativeLayer;
      ${shader.fragmentShader}`;
    if (camouflage) {
      shader.uniforms.nativeCamouflage = { value: camouflage };
      shader.fragmentShader = `uniform sampler2D nativeCamouflage;
        ${shader.fragmentShader}`.replace("#include <map_fragment>", `#include <map_fragment>
          if (vNativeLayer.z > 0.5) {
            vec3 paint = texture2D(nativeCamouflage, vNativeLayer.xy).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, paint, diffuseColor.a);
          }`);
    }
    if (occlusion) {
      shader.uniforms.nativeOcclusion = { value: occlusion };
      shader.fragmentShader = `uniform sampler2D nativeOcclusion;
        ${shader.fragmentShader}`.replace("#include <aomap_fragment>", `#include <aomap_fragment>
          if (vNativeLayer.z > 0.5) {
            float nativeAO = mix(1.0, texture2D(nativeOcclusion, vNativeLayer.xy).r, 0.75);
            reflectedLight.indirectDiffuse *= nativeAO;
            #if defined (USE_ENVMAP) && defined (STANDARD)
              float nativeDotNV = saturate(dot(geometryNormal, geometryViewDir));
              reflectedLight.indirectSpecular *= computeSpecularOcclusion(nativeDotNV, nativeAO, material.roughness);
            #endif
          }`);
    }
  };
}
