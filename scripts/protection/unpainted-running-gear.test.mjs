import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { frontalPaintKind, protectionDisplayTexels } from '../../previews/protection-result/frontal-map-mask.mjs';
import { createFrontalMapDisplay } from '../../previews/protection-result/frontal-map-render.mjs';

test('barrels, physical track textures and spare track parts stay neutral while the mantlet/skirts remain paintable', () => {
  for (const node of ['gun_barrel','gun_barrel_01','gun_barrel_02_dm','cannon_barrel','barrel_01_dm','track_r','track_l_dm'])
    assert.equal(frontalPaintKind(node, undefined, null), 0, node);
  for (const colorName of ['ussr_t_80_phys_track_c','ussr_t_80b_track_c','smooth_barrel_a_c'])
    assert.equal(frontalPaintKind('@root', undefined, null, { colorName }), 0, colorName);
  assert.equal(frontalPaintKind('spare_links', { material: { className: 'tank_traks' } }, null), 0);
  assert.equal(frontalPaintKind('bone_gun', undefined, null, { colorName: 't_80ud_gun_c' }), 1);
  assert.equal(frontalPaintKind('ex_decor_05', { group: 'body_side_screens' }, null), 1);
});

test('excluded first surface cannot paint a mixed root; raw verdict/depth and all neighboring armor remain intact', () => {
  const parts = { a_barrel_dm: { material: { className: 'tank_barrel' } }, b_hull_dm: { group: 'hull' }, c_track_dm: { material: { className: 'tank_traks' } } };
  const raw = new Uint8Array([1,2,3,255, 2,4,5,255, 1,6,7,255]);
  const surfaces = new Uint8Array([0,1,127,255, 0,2,127,255, 0,3,127,255]);
  const before = raw.slice(), display = createFrontalMapDisplay();
  display.setParts(parts);
  display.update(raw, { width:3,height:1,minZ:0,maxY:1,step:1,minX:0,maxX:10 }, surfaces);
  const material = new THREE.MeshStandardMaterial(); display.patchMaterial(material);
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <colorspace_fragment>' };
  material.onBeforeCompile(shader);
  assert.deepEqual([...shader.uniforms.frontalMapTexture.value.image.data], [1,2,3,0, 2,4,5,255, 1,6,7,0]);
  assert.deepEqual(raw, before);
  display.setBlockedVisible(true);
  assert.deepEqual(raw, before);
  assert.equal(protectionDisplayTexels(raw, surfaces, new Set()), raw);
  display.dispose(); material.dispose();
});
