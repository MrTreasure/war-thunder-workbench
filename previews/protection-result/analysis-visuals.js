import * as THREE from "three";
import { transformPoint, mirrorZ } from "./geometry.mjs";
import { playbackState } from "./playback.mjs";
import { createShotTimeline } from "./shot-timeline.mjs";
import { verdictColors } from "./presentation.mjs";
import { armorThicknessStyle } from "./armor-palette.mjs";
export function createAnalysisVisuals({
  data,
  model,
  frontalMapDisplay,
  distributionSurface,
  interior,
  scene,
  effectScene,
  draw,
  drawEffects,
  onPlayback = () => {},
}) {
  const xrays = new THREE.Group();
  const ghost = new THREE.Group();
  function refreshGhost() {
    ghost.traverse((object) => { if (object.isMesh) object.material.dispose(); });
    ghost.clear();
    for (const child of model.children) ghost.add(child.clone(true));
    ghost.traverse((object) => {
      if (!object.isMesh) return;
      const original = object.material;
      object.material = new THREE.MeshBasicMaterial({
        map: original.map ?? null,
        color: new THREE.Color(0xa9b9bd),
        transparent: true, opacity: 0.14, depthWrite: false,
        alphaTest: original.alphaTest ?? 0,
        side: THREE.FrontSide,
      });
      object.renderOrder = 3;
      object.castShadow = false;
      object.receiveShadow = false;
    });
  }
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
    const { hue, saturation, lightness } = armorThicknessStyle(data.parts[node.name].kinetic.thickness);
    const color = new THREE.Color().setHSL(hue, saturation, lightness, THREE.SRGBColorSpace);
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
      opacity: 0.04,
      depthWrite: false,
    }),
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(shellGeometry, 35),
    new THREE.LineBasicMaterial({
      color: 0xa6b6c0,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );
  const armorGeometry = shellGeometry.clone();
  armorGeometry.setAttribute("color", new THREE.Float32BufferAttribute(armorColors, 3));
  armorGeometry.computeVertexNormals();
  const armor = new THREE.Group();
  armor.add(new THREE.Mesh(armorGeometry, new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })));
  armor.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(armorGeometry, 35),
    new THREE.LineBasicMaterial({ color: 0xc5d5d4, transparent: true, opacity: 0.12, depthWrite: false }),
  ));
  armor.visible = false;
  scene.add(armor);
  if (distributionSurface) {
    distributionSurface.group.visible = false;
    scene.add(distributionSurface.group);
  }
  let mapVisible = false;
  function syncMapDisplay() {
    const distribution = mapVisible && viewMode === "exterior";
    frontalMapDisplay.setVisible(distribution);
    if (distributionSurface) distributionSurface.group.visible = distribution;
    model.visible = viewMode !== "internal" && !(distribution && distributionSurface);
    draw();
  }
  function setMapVisible(on) {
    if (mapVisible === on) return;
    mapVisible = on;
    syncMapDisplay();
  }
  const interiorEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(interior.mesh.geometry, 50),
    new THREE.LineBasicMaterial({ color: 0xc8dae1, transparent: true, opacity: 0.18, depthWrite: false }),
  );
  xrays.add(interior.mesh, interiorEdges, shell, edges, ghost);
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
  const trailPositions = new Float32Array(12);
  trailGeometry.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
  const trail = new THREE.Line(
    trailGeometry,
    new THREE.LineBasicMaterial({
      color: 0xaeeaff,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    }),
  );
  trail.frustumCulled = false;
  trail.renderOrder = 9;
  trail.visible = false;
  effectScene.add(trail);
  const projectile = new THREE.Mesh(
    new THREE.ConeGeometry(0.018, 0.22, 8),
    new THREE.MeshBasicMaterial({ color: 0xe8faff, depthTest: false }),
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
    new THREE.LineBasicMaterial({ color: 0xbda98d, transparent: true, opacity: 0.45, depthTest: false }),
  );
  sparks.frustumCulled = false;
  sparks.visible = false;
  sparks.renderOrder = 10;
  effectScene.add(sparks);
  const fragmentGeometry = new THREE.BufferGeometry();
  const fragmentLines = new THREE.LineSegments(fragmentGeometry,
    new THREE.LineBasicMaterial({ color: 0xffc85c, transparent: true, opacity: 0.65, depthTest: false }));
  fragmentLines.frustumCulled = false;
  fragmentLines.visible = false;
  effectScene.add(fragmentLines);
  // Buffer capacity grows only when needed; seek/replay reuse the same storage.
  let fragmentPositions = new Float32Array(0);
  const effectKinds = [[trail, "primary"], [projectile, "primary"],
    [fragmentLines, "secondary-fragments"], [sparks, "decorative-impact"], [flash, "decorative-impact"]];
  for (const [object, kind] of effectKinds) {
    object.userData.shotEffect = kind;
    object.material.depthWrite = false;
  }
  // Small reusable event pool: one-shot symbols, no simulated ongoing burning.
  const eventMeshes = [];
  const flameGeometry = new THREE.ConeGeometry(0.07, 0.3, 5);
  const burstGeometry = new THREE.IcosahedronGeometry(0.12, 1);
  function eventMesh(index) {
    if (!eventMeshes[index]) {
      const mesh = new THREE.Mesh(flameGeometry, new THREE.MeshBasicMaterial({
        color: 0xff9b42, transparent: true, depthTest: false, depthWrite: false,
      }));
      mesh.renderOrder = 10;
      mesh.visible = false;
      eventMeshes.push(mesh);
      effectScene.add(mesh);
    }
    return eventMeshes[index];
  }
  let frame = 0, latest = null, renderPlayback = null, resumePlayback = null,
    playing = false, currentProgress = 0;
  let viewMode = "exterior";
  function setMode(mode) {
    if (mode === viewMode) return;
    viewMode = mode;
    xrays.visible = mode === "internal";
    armor.visible = mode === "armor";
    model.visible = mode !== "internal";
    syncMapDisplay();
    if (mode === "internal") refreshGhost();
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
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    latest = renderPlayback = resumePlayback = null;
    playing = false;
    currentProgress = 0;
    fragmentLines.visible = false;
    onPlayback({ progress: 0, playing: false, reached: [] });
    trail.visible = projectile.visible = sparks.visible = flash.visible = false;
    interior.select([]);
    interior.damageDisplay?.(null);
    eventMeshes.forEach((mesh) => { mesh.visible = false; });
    draw();
    drawEffects();
  }
  function shoot(payload, direction) {
    clear();
    if (!payload.first) return;
    latest = [payload, direction];
    const first = new THREE.Vector3().fromArray(mirrorZ(payload.first.point));
    const d = new THREE.Vector3().fromArray(mirrorZ(direction)).normalize();
    const start = first.clone().addScaledVector(d, -2.2);
    const reflection = payload.damage?.reflection;
    const endPoint = reflection?.start ?? payload.trajectory.end;
    const end = endPoint ? new THREE.Vector3().fromArray(mirrorZ(endPoint)) : first.clone();
    const reflectionEnd = reflection ? new THREE.Vector3().fromArray(mirrorZ(reflection.end)) : null;
    const reflectedDirection = reflection ? new THREE.Vector3().fromArray(mirrorZ(reflection.direction)).normalize() : null;
    trail.visible = true;
    projectile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    flash.position.copy(first);
    flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
    const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(d, up).normalize();
    const vertical = new THREE.Vector3().crossVectors(side, d).normalize();
    const axes = Array.from({ length: 20 }, (_, i) => {
      const angle = i * 2.399963, spread = 0.2 + (i % 5) * 0.07;
      return d.clone().multiplyScalar(-0.35).addScaledVector(side, Math.cos(angle)*spread)
        .addScaledVector(vertical, Math.sin(angle)*spread).normalize().toArray();
    });
    const fragmentRays = payload.fragments?.rays ?? [];
    const timeline = createShotTimeline(payload);
    const displayedEffects = timeline.effects.map((effect, index) => {
      const mesh = eventMesh(index), fire = effect.type === "fire";
      mesh.geometry = fire ? flameGeometry : burstGeometry;
      mesh.material.wireframe = !fire;
      mesh.material.color.setHex(fire ? 0xff9b42 : 0xffdf91);
      mesh.userData.shotEffect = effect.type;
      mesh.position.fromArray(mirrorZ(effect.position));
      return mesh;
    });
    if (fragmentPositions.length < fragmentRays.length * 6) {
      // Replacing an attribute does not release its previous WebGL buffer.
      fragmentGeometry.dispose();
      fragmentPositions = new Float32Array(fragmentRays.length * 6);
      fragmentGeometry.setAttribute("position", new THREE.BufferAttribute(fragmentPositions, 3));
    }
    fragmentGeometry.setDrawRange(0, fragmentRays.length * 2);
    const displayedRays = fragmentRays.map((ray) => ({ start: mirrorZ(ray.start), end: mirrorZ(ray.end) }));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let previousSelection = "", previousDamage = -1, began = 0;
    const duration = 2200;
    renderPlayback = (progress) => {
      const state = playbackState(payload, progress, timeline);
      currentProgress = state.progress;
      const impact = Math.max(0, (currentProgress - 0.2) * duration / 1000);
      const fade = Math.max(0, 1 - impact / 0.7);
      const reflecting = reflection && currentProgress >= timeline.reflection.startTime;
      projectile.visible = !reduced && currentProgress < (timeline.reflection?.endTime ?? timeline.primaryEnd);
      if (currentProgress < 0.2) projectile.position.copy(start).lerp(first, currentProgress / 0.2);
      else if (reflecting) projectile.position.copy(end).lerp(reflectionEnd, state.reflectionProgress);
      else projectile.position.copy(first).lerp(end, state.pathProgress);
      projectile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), reflecting ? reflectedDirection : d);
      trailPositions.set(start.toArray(), 0);
      trailPositions.set((currentProgress < 0.2 ? projectile.position : first).toArray(), 3);
      trailPositions.set((reflecting ? end : projectile.position).toArray(), 6);
      trailPositions.set(projectile.position.toArray(), 9);
      trailGeometry.setDrawRange(0, reflection ? 4 : 3);
      trailGeometry.attributes.position.needsUpdate = true;
      for (let i = 0; i < displayedEffects.length; i++) {
        const effect = state.effects[i], mesh = displayedEffects[i];
        mesh.visible = !reduced && effect.active;
        mesh.scale.setScalar(effect.type === "fire" ? 0.7 + effect.progress : 1 + effect.progress * 5);
        mesh.material.opacity = (1 - effect.progress) * 0.8;
      }
      flash.visible = !reduced && currentProgress >= 0.2 && fade > 0;
      flash.scale.setScalar(1 + impact * 9);
      flash.material.opacity = fade;
      sparks.visible = !reduced && flash.visible;
      sparks.material.opacity = fade * 0.45;
      for (let i = 0; i < 20; i++)
        for (let e = 0; e < 2; e++)
          for (let j = 0; j < 3; j++)
            sparkPositions[i*6+e*3+j] = first.getComponent(j) + axes[i][j]*impact*(0.8+(i%3)*0.3)*(e?0.95:0.5);
      sparksGeometry.attributes.position.needsUpdate = true;
      fragmentLines.visible = state.fragmentProgress.some((amount) => amount > 0);
      for (let i = 0; i < displayedRays.length; i++) {
        const ray = displayedRays[i], amount = state.fragmentProgress[i];
        for (let j = 0; j < 3; j++) {
          fragmentPositions[i * 6 + j] = ray.start[j];
          fragmentPositions[i * 6 + 3 + j] = ray.start[j] + (ray.end[j] - ray.start[j]) * amount;
        }
      }
      if (fragmentGeometry.attributes.position) fragmentGeometry.attributes.position.needsUpdate = true;
      const fragmentContacts = state.fragmentContacts;
      if (state.damageFrame !== previousDamage) {
        previousDamage = state.damageFrame;
        interior.damageDisplay?.(state.displayDamageParts);
        draw();
      }
      const key = JSON.stringify([state.internals, fragmentContacts]);
      if (key !== previousSelection) {
        previousSelection = key;
        interior.select(state.internals, fragmentContacts);
        draw();
      }
      onPlayback({ ...state, playing });
      drawEffects();
    };
    function tick(now) {
      const progress = Math.min(1, (now - began) / duration);
      if (progress === 1) playing = false;
      renderPlayback(progress);
      if (playing) frame = requestAnimationFrame(tick);
    }
    resumePlayback = () => {
      if (reduced) { playing = false; renderPlayback(1); return; }
      cancelAnimationFrame(frame);
      if (currentProgress === 1) currentProgress = 0;
      playing = true;
      began = performance.now() - currentProgress * duration;
      renderPlayback(currentProgress);
      frame = requestAnimationFrame(tick);
    };
    if (reduced) renderPlayback(1);
    else resumePlayback();
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
    frontalMapDisplay.dispose();
    distributionSurface?.dispose();
    // Ghost clones borrow the exterior geometry; dispose only their materials.
    ghost.traverse((object) => { if (object.isMesh) object.material.dispose(); });
    ghost.clear();
    const geometries = new Set([flameGeometry, burstGeometry]), materials = new Set();
    for (const object of [armor, shell, edges, interiorEdges, pointer, trail, projectile, flash, sparks, fragmentLines, ...eventMeshes]) {
      object.traverse((child) => {
        if (child.geometry) geometries.add(child.geometry);
        if (child.material) materials.add(child.material);
      });
      object.removeFromParent();
    }
    // shellGeometry is shared with shell; exterior/interior geometry is borrowed.
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    xrays.removeFromParent();
  }
  return {
    aim,
    seek(progress) {
      cancelAnimationFrame(frame);
      playing = false;
      renderPlayback?.(progress);
    },
    togglePlayback() {
      if (playing) {
        cancelAnimationFrame(frame);
        playing = false;
        renderPlayback?.(currentProgress);
      } else resumePlayback?.();
    },
    setXray,
    setMode,
    hoverInternal(name) {
      if (interior.hover?.(name)) draw();
    },
    damage(state) { interior.damage?.(state); draw(); },
    setBlockedVisible(on) { frontalMapDisplay.setBlockedVisible(on); draw(); },
    updateMap(texels, frame, surfaceTexels, margins) {
      frontalMapDisplay.update(texels, frame, surfaceTexels, margins);
    },
    setMapVisible,
    // Existing page lifecycle calls disposeMap on teardown; keep that entry.
    disposeMap: dispose,
    dispose,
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
