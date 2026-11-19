import * as THREE from "three";
import { compileCollision, mirrorZ } from "./geometry.mjs";
import { verdictColors } from "./presentation.mjs";
export function createAnalysisVisuals({ data, model, scene, draw }) {
  const nodes = compileCollision(data.collision.nodes),
    internals = new Map(),
    xrays = new THREE.Group();
  scene.add(xrays);
  xrays.visible = false;
  for (const node of nodes) {
    if (!data.parts[node.name]?.internal) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(node.vertices.flatMap(mirrorZ), 3),
    );
    geometry.setIndex(node.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: 0x8bacbf,
        transparent: true,
        opacity: 0.22,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 22),
      new THREE.LineBasicMaterial({
        color: 0xa3b9c9,
        transparent: true,
        opacity: 0.5,
        depthTest: false,
      }),
    );
    mesh.renderOrder = 5;
    edges.renderOrder = 6;
    mesh.add(edges);
    xrays.add(mesh);
    internals.set(node.name, { mesh, edges });
  }
  const materials = new Map();
  model.traverse((object) => {
    if (object.isMesh)
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        if (!materials.has(material))
          materials.set(material, {
            opacity: material.opacity,
            transparent: material.transparent,
            depthWrite: material.depthWrite,
          });
  });
  const pointer = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(),
    1.1,
    0x54ff35,
    0.16,
    0.09,
  );
  pointer.visible = false;
  scene.add(pointer);
  const trailGeometry = new THREE.BufferGeometry();
  const trail = new THREE.Line(
    trailGeometry,
    new THREE.LineBasicMaterial({
      color: 0xffc367,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    }),
  );
  trail.renderOrder = 9;
  trail.visible = false;
  scene.add(trail);
  const projectile = new THREE.Mesh(
    new THREE.ConeGeometry(0.018, 0.22, 8),
    new THREE.MeshBasicMaterial({ color: 0xffdf86, depthTest: false }),
  );
  projectile.renderOrder = 10;
  projectile.visible = false;
  scene.add(projectile);
  const flash = new THREE.Mesh(
    new THREE.RingGeometry(0.018, 0.04, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffcb66,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  flash.visible = false;
  flash.renderOrder = 10;
  scene.add(flash);
  const sparksGeometry = new THREE.BufferGeometry(),
    sparkPositions = new Float32Array(20 * 6);
  sparksGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
  const sparks = new THREE.LineSegments(
    sparksGeometry,
    new THREE.LineBasicMaterial({ color: 0xff9a37, transparent: true, depthTest: false }),
  );
  sparks.frustumCulled = false;
  sparks.visible = false;
  sparks.renderOrder = 10;
  scene.add(sparks);
  let frame = 0,
    latest = null;
  function setXray(on) {
    xrays.visible = on;
    for (const [material, original] of materials) {
      material.opacity = on ? original.opacity * 0.14 : original.opacity;
      material.transparent = on || original.transparent;
      material.depthWrite = on ? false : original.depthWrite;
      material.needsUpdate = true;
    }
    draw();
  }
  function aim(first, direction, verdict) {
    pointer.visible = !!first;
    if (first) {
      const p = new THREE.Vector3().fromArray(mirrorZ(first.point));
      const d = new THREE.Vector3().fromArray(mirrorZ(direction)).normalize();
      pointer.position.copy(p).addScaledVector(d, -1.1);
      pointer.setDirection(d);
      pointer.setColor(verdictColors[verdict]);
    }
    draw();
  }
  function clear() {
    cancelAnimationFrame(frame);
    latest = null;
    trail.visible = projectile.visible = sparks.visible = flash.visible = false;
    for (const { mesh, edges } of internals.values()) {
      mesh.material.color.setHex(0x8bacbf);
      mesh.material.opacity = 0.22;
      edges.material.color.setHex(0xa3b9c9);
      edges.material.opacity = 0.5;
    }
    draw();
  }
  function shoot(payload, direction) {
    clear();
    if (!payload.first) return;
    latest = [payload, direction];
    for (const name of payload.internals) {
      const part = internals.get(name);
      if (part) {
        part.mesh.material.color.setHex(0xff5240);
        part.mesh.material.opacity = 0.5;
        part.edges.material.color.setHex(0xff6b54);
        part.edges.material.opacity = 1;
      }
    }
    const first = new THREE.Vector3().fromArray(mirrorZ(payload.first.point));
    const d = new THREE.Vector3().fromArray(mirrorZ(direction)).normalize();
    const start = first.clone().addScaledVector(d, -2.2);
    const last = payload.analysis.layers.at(-1)?.contact;
    const end = last ? new THREE.Vector3().fromArray(mirrorZ(last.point)) : first.clone();
    trailGeometry.setFromPoints([start, first, end]);
    trail.visible = true;
    projectile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    flash.position.copy(first);
    flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
    const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(d, up).normalize(),
      vertical = new THREE.Vector3().crossVectors(side, d).normalize();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches,
      begin = performance.now();
    function tick(now) {
      const t = (now - begin) / 1000,
        impact = Math.max(0, t - 0.26),
        fade = Math.max(0, 1 - impact / 0.7);
      projectile.visible = !reduced && t < 0.85;
      projectile.position.copy(
        t < 0.26
          ? start.clone().lerp(first, t / 0.26)
          : first.clone().lerp(end, Math.min(1, (t - 0.26) / 0.59)),
      );
      flash.visible = t >= 0.26 && fade > 0;
      flash.scale.setScalar(1 + impact * 9);
      flash.material.opacity = fade;
      sparks.visible = !reduced && flash.visible;
      sparks.material.opacity = fade;
      for (let i = 0; i < 20; i++) {
        const angle = i * 2.399963,
          spread = 0.2 + (i % 5) * 0.07;
        const axis = d
          .clone()
          .multiplyScalar(-0.35)
          .addScaledVector(side, Math.cos(angle) * spread)
          .addScaledVector(vertical, Math.sin(angle) * spread)
          .normalize();
        for (let e = 0; e < 2; e++)
          sparkPositions.set(
            first
              .clone()
              .addScaledVector(axis, impact * (0.8 + (i % 3) * 0.3) * (e ? 0.95 : 0.5))
              .toArray(),
            i * 6 + e * 3,
          );
      }
      sparksGeometry.attributes.position.needsUpdate = true;
      draw();
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    if (reduced) {
      projectile.visible = false;
      draw();
    } else frame = requestAnimationFrame(tick);
  }
  return {
    aim,
    setXray,
    clear,
    shoot,
    replay() {
      if (latest) {
        const saved = latest;
        shoot(...saved);
      }
    },
  };
}
