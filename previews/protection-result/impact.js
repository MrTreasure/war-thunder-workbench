import * as THREE from "three";

export function enableImpact({ scene, camera, target, canvas, draw, radius }) {
  const ray = new THREE.Raycaster();
  const effect = new THREE.Group();
  const flash = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 1, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffd395,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const count = 18;
  const positions = new Float32Array(count * 6);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const streaks = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: 0xffc275, transparent: true, depthWrite: false }),
  );
  streaks.frustumCulled = false;
  effect.add(flash, streaks);
  scene.add(effect);
  effect.visible = false;
  let frame = 0,
    gesture = null;
  const up = new THREE.Vector3(0, 0, 1);
  function impact(horizontal, vertical) {
    ray.setFromCamera(new THREE.Vector2(horizontal, vertical), camera);
    const hit = ray.intersectObject(target, true)[0];
    if (!hit?.face) return;
    const normal = hit.face.normal
      .clone()
      .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld));
    if (normal.dot(ray.ray.direction) > 0) normal.negate();
    effect.position.copy(hit.point).addScaledVector(normal, radius * 0.002);
    effect.quaternion.setFromUnitVectors(up, normal);
    effect.visible = true;
    const start = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    streaks.visible = !reduced;
    const seeds = Array.from({ length: count }, () => [
      Math.random() * 2 * Math.PI,
      0.2 + Math.random(),
      0.3 + Math.random(),
    ]);
    cancelAnimationFrame(frame);
    function tick(now) {
      const progress = Math.min(1, (now - start) / 560);
      flash.scale.setScalar(radius * (reduced ? 0.035 : 0.015 + progress * 0.065));
      flash.material.opacity = 0.9 * (1 - progress);
      streaks.material.opacity = 1 - progress;
      for (const [index, [angle, spread, lift]] of seeds.entries()) {
        for (let end = 0; end < 2; end++) {
          const length = radius * (progress + 0.012) * (end ? 0.21 : 0.15);
          const offset = index * 6 + end * 3;
          positions.set(
            [Math.cos(angle) * spread * length, Math.sin(angle) * spread * length, lift * length],
            offset,
          );
        }
      }
      geometry.attributes.position.needsUpdate = true;
      effect.visible = progress < 1;
      draw();
      if (effect.visible) frame = requestAnimationFrame(tick);
    }
    tick(start);
  }
  canvas.addEventListener("pointerdown", (event) => {
    gesture =
      event.button === 0 && event.isPrimary
        ? { id: event.pointerId, x: event.clientX, y: event.clientY }
        : null;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (
      gesture?.id === event.pointerId &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 6
    )
      gesture = null;
  });
  canvas.addEventListener("pointercancel", () => {
    gesture = null;
  });
  canvas.addEventListener("pointerup", (event) => {
    if (gesture?.id !== event.pointerId) return;
    const down = gesture;
    gesture = null;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    const rect = canvas.getBoundingClientRect();
    impact(
      ((event.clientX - rect.left) * 2) / rect.width - 1,
      1 - ((event.clientY - rect.top) * 2) / rect.height,
    );
  });
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "豹 2A4 三维外观。轻点车体显示表面命中效果，拖动旋转，双指缩放。按 Enter 在视图中心触发效果。",
  );
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.repeat) impact(0, 0);
  });
}
