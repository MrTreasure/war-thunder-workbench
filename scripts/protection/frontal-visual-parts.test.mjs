import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import * as THREE from 'three';
import { createFrontalPartLookup, frontalPaintKind } from '../../previews/protection-result/frontal-map-mask.mjs';
import { createFrontalMapDisplay } from '../../previews/protection-result/frontal-map-render.mjs';
import { nativeExterior } from '../../previews/protection-result/native-models.js';
import { createNativeDecoder } from '../../previews/protection-result/native-decoder.mjs';
import { compileCollision } from '../../previews/protection-result/geometry.mjs';
import { createFrontalSampler } from '../../previews/protection-result/engine/frontal-sampler.mjs';
import { readProtectionSurface } from '../../previews/protection-result/protection-map-surface.mjs';

const software = { software: true, anisotropy: 1 };
function dispose(root) {
  const materials = new Set(), textures = new Set();
  root.traverse(mesh => {
    mesh.geometry?.dispose();
    if (mesh.material) materials.add(mesh.material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}
function fixture(entries, materials, parts = {}) {
  const chunks = []; let offset = 0;
  const field = values => {
    const bytes = new Uint8Array(values.buffer);
    const result = { offset, count: values.length };
    offset += bytes.length; chunks.push(bytes); return result;
  };
  const meshes = entries.map(entry => ({
    positions: field(new Float32Array([0,0,0, 0,1,0, 0,0,1])),
    normals: field(new Float32Array([1,0,0, 1,0,0, 1,0,0])),
    uv: field(new Float32Array([0,0, 1,0, 0,1])),
    uv1: field(new Float32Array([.25,.25, .75,.25, .25,.75])),
    indices: field(new Uint32Array([0,1,2])),
    hasUv1: true, material: 0, ...entry,
  }));
  const binary = new Uint8Array(offset); let cursor = 0;
  for (const chunk of chunks) { binary.set(chunk, cursor); cursor += chunk.length; }
  const exterior = { binary, metadata: { meshes } };
  return { exterior, motion: exterior, materials: materials.map(material => ({ blend: false, ...material })), data: { vehicleId: 'layer-test-vehicle', parts } };
}
const image = () => ({ binary: new Uint8Array([128,128,128,255]), metadata: { width: 1, height: 1 } });
function shaderFor(display, material = new THREE.MeshStandardMaterial()) {
  display.patchMaterial(material);
  const shader = { uniforms: {},
    vertexShader: 'uniform mat4 modelMatrix; attribute vec3 position; void main() {\n#include <begin_vertex>\ngl_Position = vec4(transformed, 1.0);\n}',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0);\n#include <colorspace_fragment>\n}',
  };
  material.onBeforeCompile(shader);
  return { shader, material };
}

test('only proven independent accessories and glass/net elements lose paint; armor semantics win over names', () => {
  for (const node of ['suspension_l_01', 'suspension_r_06_02', 'ex_lantern_b_03', 'ex_lantern_01', 'bone_mg_twin_01', 'bone_mg_aa_v_01'])
    assert.equal(frontalPaintKind(node, undefined, null), 0, node);
  for (const node of ['@root','bone_turret','bone_gun','hatch_01','ex_armor_body_l_01','ex_decor_01','skin_01','bone_roll_02'])
    assert.equal(frontalPaintKind(node, undefined, null), 1, node);
  for (const [node, group] of [['ex_decor_05','body_side_screens'],['ex_armor_turret_08','chassis']])
    assert.equal(frontalPaintKind(node, { group }, null), 1, node);
  assert.equal(frontalPaintKind('suspension_armor', { group: 'hull' }, null), 1);
  for (const material of [{ class: 'dynamic_pbr_glass' }, { class: 'dynamic_glass_chrome' },
    { color: 'net_b_c' }, { colorName: 'net_b_c', color: image() }])
    assert.equal(frontalPaintKind('@root', undefined, null, material), 0);
  assert.equal(frontalPaintKind('@root', undefined, null, { class: 'dynamic_tank_atest', colorName: 't_80ud_body_c', color: image() }), 1);
});

test('exact visual lookup matches the real sampler surface ID including a high byte; mixed roots stay ID zero', async () => {
  const parts = Object.fromEntries(Array.from({ length: 512 }, (_, i) => [`a${String(i).padStart(3,'0')}_dm`, { internal: false }]));
  parts.z_plate_dm = { internal: false, group: 'hull' };
  const lookup = createFrontalPartLookup(parts);
  assert.equal(lookup('z_plate').id, 513);
  assert.deepEqual(lookup('z_plate'), lookup('z_plate_dm'));
  assert.equal(lookup('z_plate').part, parts.z_plate_dm);
  for (const node of ['@root','bone_gun','z_plate_01','__proto__']) assert.deepEqual(lookup(node), { part: undefined, id: 0 });
  const nodes = compileCollision([{ name: 'z_plate_dm', behavior: 1, kind: 'Mesh',
    transform: [[1,0,0],[0,1,0],[0,0,1],[0,0,0]], positions: [[0,0,0],[0,1,0],[0,0,1]], indices: [0,1,2] }]);
  const sample = createFrontalSampler({ bounds: [[0,1],[0,1],[0,1]], nodes, parts,
    resolve: request => request, calculate: () => ({ status: 'unknown', layers: [] }), vehicleId: 'fixture' });
  let final;
  for await (const chunk of sample({ ammoId: 'fixture', distanceM: 500,
    frame: { width: 1, height: 1, startX: 2, minX: 0, maxX: 1, minZ: 0, maxY: .5, step: .5 } }, { pause: async () => {} })) final = chunk;
  assert.equal(readProtectionSurface(final.surfaceTexels).id, lookup('z_plate').id);
});

test('native batching preserves per-triangle part IDs, excluded paint and unknown mixed geometry', () => {
  const parts = { z_plate_dm: { group: 'hull' }, a_plate_dm: { group: 'hull' } };
  const entries = ['@root','z_plate','suspension_l_01','a_plate'].map(node => ({ node }));
  const decoded = fixture(entries, [{ name: 'one-material' }], parts);
  const display = createFrontalMapDisplay();
  const root = nativeExterior(decoded, { ...software, frontalMapDisplay: display });
  assert.equal(root.children.length, 1);
  const { geometry } = root.children[0];
  assert.equal(geometry.attributes.position.count, 12);
  assert.equal(geometry.index.count, 12);
  assert.equal(geometry.attributes.frontalPartId.normalized, false);
  assert.deepEqual([...geometry.attributes.frontalPartId.array], [0,0,0, 2,2,2, 0,0,0, 1,1,1]);
  assert.deepEqual([...geometry.attributes.frontalPaint.array], [1,1,1, 1,1,1, 0,0,0, 1,1,1]);
  dispose(root); display.dispose();
});

test('explicit separated layers enable all vehicle IDs, coexist with portrait UVs and survive motion material reuse', () => {
  for (const layer of ['camoLayer', 'occlusionLayer']) {
    const decoded = fixture([{ node: '@root' }, { node: 'hatch', hasUv1: false }], [{ name: 'layered', color: image(), [layer]: image() }]);
    const display = createFrontalMapDisplay();
    const root = nativeExterior(decoded, { ...software, frontalMapDisplay: display, portraitMaterialLayers: true });
    const mesh = root.children[0], { geometry, material } = mesh;
    assert.deepEqual([...geometry.attributes.nativeLayerWeight.array], [1,1,1,0,0,0]);
    assert.deepEqual([...geometry.attributes.portraitHasUv1.array], [1,1,1,0,0,0]);
    assert.deepEqual(geometry.attributes.nativeLayerUv.array, geometry.attributes.portraitUv1.array);
    const shader = { uniforms: {}, vertexShader: '#include <uv_vertex>\n#include <begin_vertex>', fragmentShader: '#include <map_fragment>\n#include <aomap_fragment>\n#include <colorspace_fragment>' };
    material.onBeforeCompile(shader);
    assert(shader.uniforms[layer === 'camoLayer' ? 'nativeCamouflage' : 'nativeOcclusion'].value.isTexture);
    assert(shader.vertexShader.includes('vFrontalPartId = frontalPartId;'));
    const motion = nativeExterior(decoded, { ...software, motion: true, sharedMaterials: root, frontalMapDisplay: display });
    assert.equal(motion.children[0].material, material);
    assert.deepEqual([...motion.children[0].geometry.attributes.nativeLayerWeight.array], [1,1,1,0,0,0]);
    motion.children[0].geometry.dispose(); dispose(root); display.dispose();
  }
});

test('the emitted shared shader rejects foreign or missing IDs without relaxing mixed geometry depth/normal checks', () => {
  const display = createFrontalMapDisplay(), { shader, material } = shaderFor(display);
  const gate = shader.fragmentShader.match(/if \((vFrontalPartId > 0\.5 && \(!protectionSurfaceAvailable[\s\S]*?)\) return lit;/);
  assert(gate, 'the visual part identity gate must be present in the shared shader');
  const rejects = new Function('vFrontalPartId', 'protectionSurfaceAvailable', 'centerSurface', `const abs = Math.abs; return ${gate[1]};`);
  for (const id of [1,255,256,513,65535]) {
    const surface = { r: id >> 8, g: id & 255 };
    assert.equal(rejects(id, true, surface), false);
    assert.equal(rejects(id === 65535 ? id - 1 : id + 1, true, surface), true);
    assert.equal(rejects(id, false, surface), true);
    assert.equal(rejects(id, true, { r: 0, g: 0 }), true);
    assert.equal(rejects(0, true, surface), false, 'mixed ID keeps its geometric path');
  }
  assert.equal(rejects(0, false, { r: 0, g: 0 }), false);
  assert(shader.fragmentShader.includes('dot(protectionSurfaceNormal(centerSurface), geometricNormal) < 0.5'));
  assert(shader.fragmentShader.includes('frontalSurfaceCoverage(center, vec2(centerPixel) - pixel, gradient, surfaceDepth)'));
  assert.deepEqual(material.defaultAttributeValues.frontalPartId, [0]);
  display.dispose(); material.dispose();
});

test('shared tint vertex and fragment shaders compile as GLSL ES 3 without a browser', t => {
  if (spawnSync('glslangValidator', ['--version']).error?.code === 'ENOENT') return t.skip('glslangValidator unavailable');
  const display = createFrontalMapDisplay(), { shader, material } = shaderFor(display);
  const prefix = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  const sources = {
    vert: prefix + '#define attribute in\n#define varying out\n' + shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position;'),
    frag: prefix + '#define varying in\nout vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n' + shader.fragmentShader.replace('#include <colorspace_fragment>', ''),
  };
  for (const [stage, source] of Object.entries(sources)) {
    const result = spawnSync('glslangValidator', ['--stdin', '-S', stage], { input: source, encoding: 'utf8' });
    assert.equal(result.status, 0, `${stage}: ${result.stdout}\n${result.stderr}`);
  }
  display.dispose(); material.dispose();
});

test('real T80UD capture worker preserves texture names and its LOD0 armor IDs/accessory masks survive native batching', async t => {
  const registry = JSON.parse(readFileSync(new URL('../../data/protection-native-registry.json', import.meta.url)));
  const target = registry.targets.ussr_t_80ud;
  const directory = process.env.WT_NATIVE_RESOURCES ?? '/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/protection-resources';
  const read = key => {
    const bytes = readFileSync(`${directory}/${key}`);
    assert.equal(bytes.length, registry.resources[key].size);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), registry.resources[key].sha256);
    return bytes;
  };
  const parameterBytes = readFileSync(new URL('../../data/generated/protection-targets/ussr_t_80ud.json', import.meta.url));
  assert.equal(createHash('sha256').update(parameterBytes).digest('hex'), target.dataSha256);
  const data = JSON.parse(parameterBytes), parts = data.parts;
  const decode = await createNativeDecoder(readFileSync(new URL('../../artifacts/private-native-browser/decoder.wasm', import.meta.url)));
  const descriptor = decode(0, read(target.descriptor), { model: target.model }).metadata;
  // Run the actual capture entry point and transferred materials. Never inject
  // colorName in this test: that previously hid a missing worker field.
  const moduleUrl = new URL('../../previews/protection-result/native-worker.js', import.meta.url).href;
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(`
    import { parentPort } from 'node:worker_threads';
    globalThis.self = globalThis;
    globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
    await import(${JSON.stringify(moduleUrl)});
    parentPort.on('message', data => self.onmessage({ data }));
    parentPort.postMessage({ type: 'ready' });
  `)));
  t.after(() => worker.terminate());
  const { exterior, materials } = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Capture worker timed out')), 60000);
    t.after(() => clearTimeout(timeout));
    worker.on('error', reject);
    worker.on('exit', code => { if (code !== 0) reject(Error(`Capture worker exited ${code}`)); });
    worker.on('message', message => {
      try {
        if (message.type === 'ready') worker.postMessage({ type: 'load', target: { ...target, data }, resources: registry.resources,
          detail: true, exteriorOnly: true, separateMaterialLayers: true,
          wasm: readFileSync(new URL('../../artifacts/private-native-browser/decoder.wasm', import.meta.url)) });
        else if (message.type === 'resource') {
          const bytes = new Uint8Array(read(message.key));
          worker.postMessage({ type: 'resource', id: message.id, bytes }, [bytes.buffer]);
        } else if (message.type === 'error') reject(Error(message.message));
        else if (message.type === 'complete') { clearTimeout(timeout); resolve(message.result); }
      } catch (error) { reject(error); }
    });
  });
  assert.equal(materials.length, descriptor.materials.length);
  for (const [index, material] of materials.entries()) {
    assert.equal(material.colorName, descriptor.materials[index].color, `worker material ${index} retains the original texture name`);
    if (material.color) assert(material.color.binary instanceof Uint8Array, 'the display color is decoded pixels, not a texture-name string');
  }
  assert(materials.some(material => material.colorName === 'net_b_c' && material.color?.binary.length > 0));
  assert(materials.some(material => material.camoLayer || material.occlusionLayer));
  const display = createFrontalMapDisplay(target.id), root = nativeExterior({ data, exterior, materials }, { ...software, frontalMapDisplay: display });
  const sorted = Object.keys(parts).sort();
  let originalVertices = 0, originalIndices = 0;
  for (const material of materials) {
    const entries = exterior.metadata.meshes.filter(mesh => materials[mesh.material] === material);
    if (!entries.length) continue;
    const mesh = root.children.find(child => child.material.name === material.name);
    assert(mesh);
    const paint = mesh.geometry.attributes.frontalPaint, ids = mesh.geometry.attributes.frontalPartId;
    let start = 0;
    for (const entry of entries) {
      const count = entry.positions.count / 3, key = parts[entry.node] ? entry.node : `${entry.node}_dm`;
      const id = sorted.indexOf(key) + 1;
      assert(ids.array.subarray(start, start + count).every(value => value === id), entry.node);
      const values = paint.array.subarray(start, start + count);
      if (/^(?:suspension_|ex_lantern_|bone_mg_|gun_barrel)/.test(entry.node) || material.class.includes('glass') || material.colorName === 'net_b_c' || /(?:^|_)(?:track|barrel)(?:_|$)/.test(material.colorName ?? '') || ['tank_barrel','tank_traks'].includes(parts[key]?.material?.className))
        assert(values.every(value => value === 0), `${entry.node}/${material.name}`);
      else if (['@root','bone_turret','bone_gun'].includes(entry.node) || parts[key]?.group === 'body_side_screens')
        assert(values.every(value => value === 1), `${entry.node}/${material.name}`);
      start += count; originalVertices += count; originalIndices += entry.indices.count;
    }
    assert.equal(mesh.geometry.attributes.position.count, start);
  }
  assert.equal(root.children.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0), originalVertices);
  assert.equal(root.children.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0), originalIndices);
  assert.equal(originalIndices / 3, 465319);
  dispose(root); display.dispose();
});
