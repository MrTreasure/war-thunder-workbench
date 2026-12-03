import * as THREE from "three";
import { mirrorZ, transformPoint } from "./geometry.mjs";
import { frontalPaintKind } from "./frontal-map-mask.mjs";

// Exact native collision triangles, baked to the viewer's world coordinates.
// No hull fitting, missing-part proxies, textures or extra render passes. Unknown
// damage parts keep geometry but cannot receive paint. Unmapped physical
// collision proxies are not armor and must not cover damage-model surfaces.
// Unknown sampled cells are
// left neutral by the shared frontal-map shader. The display owns its uniforms.
export function createAnalysisSurface(nodes, parts, frontalMapDisplay) {
  const positions = [], indices = [], paint = [];
  for (const node of nodes) {
    const part = parts[node.name];
    if (node.enabled === false || !(node.behavior & 1) || part?.internal) continue;
    if (!part && !node.name.endsWith("_dm")) continue;
    const offset = positions.length / 3;
    const kind = part ? frontalPaintKind(node.name, part, frontalMapDisplay.fenderMask) : 0;
    for (const point of node.positions) {
      positions.push(...mirrorZ(transformPoint(point, node.transform)));
      paint.push(kind);
    }
    const [a, b, c] = node.transform;
    const determinant = a[0] * (b[1] * c[2] - b[2] * c[1])
      + a[1] * (b[2] * c[0] - b[0] * c[2])
      + a[2] * (b[0] * c[1] - b[1] * c[0]);
    // The final Z mirror reverses orientation once; preserve native outward
    // normals for both positive and negative native transform determinants.
    for (let i = 0; i < node.indices.length; i += 3) {
      const [x, y, z] = node.indices.slice(i, i + 3);
      indices.push(offset + x, offset + (determinant > 0 ? z : y), offset + (determinant > 0 ? y : z));
    }
  }
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute("frontalPaint", new THREE.Uint8BufferAttribute(paint, 1));
  indexed.setIndex(indices);
  // Native collision vertices are shared across hard edges. Expand exactly the
  // existing oriented triangles so normals remain constant within each face.
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ color: 0xa4b1b7, side: THREE.FrontSide });
  frontalMapDisplay.patchMaterial(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "native-collision-distribution-surface";
  const group = new THREE.Group();
  group.add(mesh);
  group.visible = false;
  let disposed = false;
  return {
    group, mesh,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.visible = false;
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
