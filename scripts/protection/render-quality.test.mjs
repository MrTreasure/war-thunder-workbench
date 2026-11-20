import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { configureLighting, useEnhancedRendering } from "../../previews/protection-result/render-quality.mjs";
test("expensive AO runs only for stationary hardware-rendered HD exterior, never analysis overlays", () => {
  const state = { software: false, detail: true, moving: false, mode: "exterior", map: false };
  assert.equal(useEnhancedRendering(state), true);
  for (const patch of [{ software: true }, { detail: false }, { moving: true }, { mode: "armor" }, { mode: "internal" }, { map: true }])
    assert.equal(useEnhancedRendering({ ...state, ...patch }), false);
});
test("lighting uses a bounded cached shadow map and disables it on software renderers", () => {
  const renderer = { shadowMap: {} }, scene = new THREE.Scene();
  const lights = configureLighting(renderer, scene, false);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(lights.key.shadow.mapSize.x, 1024);
  assert.equal(lights.key.castShadow, true);
  assert.equal(scene.environmentIntensity, 0.65);
  configureLighting(renderer, new THREE.Scene(), true);
  assert.equal(renderer.shadowMap.enabled, false);
});
