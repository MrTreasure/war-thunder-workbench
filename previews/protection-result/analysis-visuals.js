import * as THREE from "three";
import { transformPoint, mirrorZ } from "./geometry.mjs";
import { verdictColors } from "./presentation.mjs";
export function createAnalysisVisuals({
  data,
  model,
  interior,
  scene,
  effectScene,
  draw,
  drawEffects,
}) {
  const xrays = new THREE.Group();
  const positions = [],
    indices = [],
    armorColors = [];
  for (const node of data.collision.nodes) {
    if (
      node.enabled === false ||
      !data.parts[node.name] ||
      data.parts[node.name].internal ||
      !(node.behavior & 1)
    )
      continue;
    const offset = positions.length / 3;
    const value = Math.min(1, Math.log1p(data.parts[node.name].kinetic.thickness) / Math.log(501));
    const color = new THREE.Color().setHSL(0.62 - value * 0.62, 0.7, 0.48);
    for (let i = 0; i < node.positions.length; i++) armorColors.push(color.r, color.g, color.b);
    for (const point of node.positions)
      positions.push(...mirrorZ(transformPoint(point, node.transform)));
    const [a, b, c] = node.transform;
    const determinant =
      a[0] * (b[1] * c[2] - b[2] * c[1]) +
      a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
    for (let i = 0; i < node.indices.length; i += 3) {
      const triangle = node.indices.slice(i, i + 3);
      if (determinant > 0) [triangle[1], triangle[2]] = [triangle[2], triangle[1]];
      indices.push(...triangle.map((index) => index + offset));
    }
  }
  const shellGeometry = new THREE.BufferGeometry();
  shellGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  shellGeometry.setIndex(indices);
  const shell = new THREE.Mesh(
    shellGeometry,
    new THREE.MeshBasicMaterial({
      color: 0x879da8,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
    }),
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(shellGeometry, 35),
    new THREE.LineBasicMaterial({
      color: 0xa6b6c0,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
    }),
  );
  const armorGeometry = shellGeometry.clone();
  armorGeometry.setAttribute("color", new THREE.Float32BufferAttribute(armorColors, 3));
  const armor = new THREE.Mesh(armorGeometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
  armor.visible = false;
  scene.add(armor);
  xrays.add(interior.mesh, shell, edges);
  scene.add(xrays);
  xrays.visible = false;
  const pointer = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(),
    1.1,
    0x54ff35,
    0.16,
    0.09,
  );
  pointer.visible = false;
  effectScene.add(pointer);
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
  effectScene.add(trail);
  const projectile = new THREE.Mesh(
    new THREE.ConeGeometry(0.018, 0.22, 8),
    new THREE.MeshBasicMaterial({ color: 0xffdf86, depthTest: false }),
  );
  projectile.renderOrder = 10;
  projectile.visible = false;
  effectScene.add(projectile);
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
  effectScene.add(flash);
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
  effectScene.add(sparks);
  let frame = 0,
    latest = null;
  let viewMode = "exterior";
  function setMode(mode) {
    if (mode === viewMode) return;
    viewMode = mode;
    xrays.visible = mode === "internal";
    armor.visible = mode === "armor";
    model.visible = mode === "exterior";
    draw();
  }
  function setXray(on) {
    setMode(on ? "internal" : "exterior");
  }
  function aim(first, direction, verdict) {
    if (!first && !pointer.visible) return;
    pointer.visible = !!first;
    if (first) {
      const p = new THREE.Vector3().fromArray(mirrorZ(first.point));
      const d = new THREE.Vector3().fromArray(mirrorZ(direction)).normalize();
      pointer.position.copy(p).addScaledVector(d, -1.1);
      pointer.setDirection(d);
      pointer.setColor(verdictColors[verdict]);
    }
    drawEffects();
  }
  function clear() {
    cancelAnimationFrame(frame);
    latest = null;
    trail.visible = projectile.visible = sparks.visible = flash.visible = false;
    interior.select([]);
    draw();
    drawEffects();
  }
  function shoot(payload, direction) {
    clear();
    if (!payload.first) return;
    latest = [payload, direction];
    interior.select(payload.internals);
    draw();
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
      drawEffects();
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    if (reduced) {
      projectile.visible = false;
      drawEffects();
    } else frame = requestAnimationFrame(tick);
  }
  return {
    aim,
    setXray,
    setMode,
    async warmEffects(render) {
      const objects = [pointer, projectile, flash, sparks];
      const visible = objects.map((o) => o.visible);
      objects.forEach((o) => (o.visible = true));
      try {
        await render();
      } finally {
        objects.forEach((o, i) => (o.visible = visible[i]));
      }
    },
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
