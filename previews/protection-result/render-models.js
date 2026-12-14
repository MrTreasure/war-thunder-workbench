import * as THREE from "three";
import { mirrorZ, transformPoint } from "./geometry.mjs";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import presentation from "../../data/protection-presentation.json" with { type: "json" };
// The exported rest pose has baked world coordinates. Bake any remaining node
// transform before merging; never apply this to an animated/articulated model.
export function batchExterior(root) {
  root.updateMatrixWorld(true);
  const batches = new Map(), originals = [];
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) throw Error("Unexpected exterior material array");
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const group = batches.get(mesh.material) ?? [];
    group.push(geometry);
    batches.set(mesh.material, group);
    originals.push(mesh);
  });
  const result = new THREE.Group();
  for (const [material, geometries] of batches) {
    const merged = mergeGeometries(geometries, false);
    if (!merged) throw Error("Exterior batching failed");
    result.add(new THREE.Mesh(merged, material));
    geometries.forEach((g) => g.dispose());
  }
  originals.forEach((m) => m.geometry.dispose());
  return result;
}
export function batchInterior(root, parts, fallbackNodes = []) {
  for (const node of fallbackNodes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        node.positions.flatMap((p) => mirrorZ(transformPoint(p, node.transform))),
        3,
      ),
    );
    const matrix = new THREE.Matrix3().set(
      ...[0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => node.transform[column][row])),
    );
    const indices = [...node.indices];
    if (matrix.determinant() > 0)
      for (let i = 0; i < indices.length; i += 3)
        [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(new Float32Array(node.positions.length * 2), 2),
    );
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
    mesh.userData.protectionPart = node.name;
    root.add(mesh);
  }
  root.updateMatrixWorld(true);
  const geometries = [],
    ranges = new Map();
  let offset = 0;
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const count = geometry.attributes.position.count;
    let part = mesh.userData.protectionPart;
    for (let node = mesh.parent; !part && node; node = node.parent)
      part = node.userData.protectionPart;
    const color = new THREE.Color(presentation.internalGroups[parts[part]?.group]?.color ?? "#a4b1b7"),
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    if (part) {
      const list = ranges.get(part) ?? [];
      list.push({ start: offset, count, color });
      ranges.set(part, list);
    }
    offset += count;
    geometries.push(geometry);
  });
  const geometry = mergeGeometries(geometries, false);
  if (!geometry) throw Error("Interior batching failed");
  geometries.forEach((g) => g.dispose());
  root.traverse((m) => {
    if (m.isMesh) {
      m.geometry.dispose();
      m.material.dispose();
    }
  });
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const highlight = new THREE.Color(0xaeeaff),
    base = geometry.attributes.color.array.slice();
  let selected = [], fragments = [], hovered = null, damageState = {}, displayDamage = null;
  function recolor() {
    const colors = geometry.attributes.color;
    colors.array.set(base);
    for (const [name, state] of Object.entries(displayDamage ?? damageState)) {
      if (state.fraction >= 1) continue;
      const color = new THREE.Color(state.fraction === 0 ? 0x353238 : state.fraction < 0.4 ? 0xec5942 : 0xe8ac43);
      for (const range of ranges.get(name) ?? [])
        for (let i = range.start; i < range.start + range.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    }
    // Replay may override display HP; committed cumulative HP stays separate.
    // Reached contacts from this shot take priority over either HP palette.
    const possible = new THREE.Color(0xffbd59);
    for (const name of fragments)
      for (const range of ranges.get(name) ?? [])
        for (let i = range.start; i < range.start + range.count; i++)
          colors.setXYZ(i, possible.r, possible.g, possible.b);
    for (const name of selected)
      for (const range of ranges.get(name) ?? [])
        for (let i = range.start; i < range.start + range.count; i++)
          colors.setXYZ(i, highlight.r, highlight.g, highlight.b);
    if (hovered) {
      const hoverColor = new THREE.Color(0xd7f5ff);
      for (const range of ranges.get(hovered) ?? [])
        for (let i = range.start; i < range.start + range.count; i++)
          colors.setXYZ(i, hoverColor.r, hoverColor.g, hoverColor.b);
    }
    colors.needsUpdate = true;
  }
  function select(names, fragmentNames = []) { selected = names; fragments = fragmentNames; recolor(); }
  function hover(name) {
    if (hovered === name) return false;
    hovered = name;
    recolor();
    return true;
  }
  function damage(state) { damageState = state ?? {}; recolor(); }
  // null ends replay's display override and reveals the latest committed HP.
  function damageDisplay(state) { displayDamage = state; recolor(); }
  return { mesh, select, hover, damage, damageDisplay, partCount: ranges.size };
}
