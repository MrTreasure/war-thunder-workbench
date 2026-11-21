import * as THREE from "three";
import { transformPoint, mirrorZ } from "./geometry.mjs";
import { playbackState } from "./playback.mjs";
import { verdictColors } from "./presentation.mjs";
import { armorThicknessStyle } from "./armor-palette.mjs";
export function createAnalysisVisuals({
  data,
  model,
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
  const mapMaterial = new THREE.ShaderMaterial({
    uniforms: { distribution: { value: null }, grid: { value: new THREE.Vector4() }, depthSpan: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 surface;
      varying float frontNormal;
      void main() {
        surface = (modelMatrix * vec4(position, 1.0)).xyz;
        frontNormal = (modelMatrix * vec4(normal, 0.0)).x;
        gl_Position = projectionMatrix * viewMatrix * vec4(surface, 1.0);
      }`,
    fragmentShader: `uniform sampler2D distribution;
      uniform vec4 grid;
      uniform vec3 depthSpan;
      varying vec3 surface;
      varying float frontNormal;
      void main() {
        vec2 uv = vec2((-surface.z - grid.x) / grid.z, (grid.y - surface.y) / grid.w);
        if (frontNormal <= 0.04 || any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) discard;
        vec3 cell = floor(texture2D(distribution, uv).rgb * 255.0 + 0.5);
        float surfaceX = depthSpan.x + depthSpan.y * (cell.g * 256.0 + cell.b) / 65535.0;
        if (cell.r < 0.5 || abs(surface.x - surfaceX) > depthSpan.z) discard;
        if (cell.r < 1.5) gl_FragColor = vec4(0.25, 1.0, 0.094, 0.60);
        else if (cell.r < 2.5) gl_FragColor = vec4(1.0, 0.23, 0.16, 0.54);
        else gl_FragColor = vec4(0.66, 0.73, 0.78, 0.38);
      }`,
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const distributionModel = new THREE.Group();
  distributionModel.visible = false;
  scene.add(distributionModel);
  let mapTexture = null, mapVisible = false;
  function setMapVisible(on) {
    mapVisible = on;
    distributionModel.visible = on && viewMode === "exterior";
    draw();
  }
  function syncMapVisibility() {
    if (!distributionModel.visible) return;
    distributionModel.children.forEach((copy, index) => { copy.visible = model.children[index].visible; });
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
  const trail = new THREE.Line(
    trailGeometry,
    new THREE.LineBasicMaterial({
      color: 0xffc367,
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
  const fragmentGeometry = new THREE.BufferGeometry();
  const fragmentLines = new THREE.LineSegments(fragmentGeometry,
    new THREE.LineBasicMaterial({ color: 0xffc85c, transparent: true, opacity: 0.65, depthTest: false }));
  fragmentLines.frustumCulled = false;
  fragmentLines.visible = false;
  effectScene.add(fragmentLines);
  let frame = 0, latest = null, renderPlayback = null, resumePlayback = null,
    playing = false, currentProgress = 0;
  let viewMode = "exterior";
  function setMode(mode) {
    if (mode === viewMode) return;
    viewMode = mode;
    if (mode === "internal") refreshGhost();
    xrays.visible = mode === "internal";
    armor.visible = mode === "armor";
    model.visible = mode !== "internal";
    distributionModel.visible = mapVisible && mode === "exterior";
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
    latest = renderPlayback = resumePlayback = null;
    playing = false;
    currentProgress = 0;
    fragmentLines.visible = false;
    onPlayback({ progress: 0, playing: false, reached: [] });
    trail.visible = projectile.visible = sparks.visible = flash.visible = false;
    interior.select([]);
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
    const end = payload.trajectory.end ? new THREE.Vector3().fromArray(mirrorZ(payload.trajectory.end)) : first.clone();
    const trailPositions = new Float32Array(9);
    trailGeometry.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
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
    fragmentGeometry.setAttribute("position", new THREE.Float32BufferAttribute(
      fragmentRays.flatMap((r) => [...mirrorZ(r.start), ...mirrorZ(r.end)]), 3));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let previousSelection = "", began = 0;
    const duration = 2200;
    renderPlayback = (progress) => {
      currentProgress = Math.max(0, Math.min(1, progress));
      const state = playbackState(payload, currentProgress);
      const impact = Math.max(0, (currentProgress - 0.2) * duration / 1000);
      const fade = Math.max(0, 1 - impact / 0.7);
      projectile.visible = !reduced && currentProgress < 0.85;
      if (currentProgress < 0.2) projectile.position.copy(start).lerp(first, currentProgress / 0.2);
      else projectile.position.copy(first).lerp(end, state.pathProgress);
      trailPositions.set(start.toArray(), 0);
      trailPositions.set((currentProgress < 0.2 ? projectile.position : first).toArray(), 3);
      trailPositions.set(projectile.position.toArray(), 6);
      trailGeometry.attributes.position.needsUpdate = true;
      flash.visible = currentProgress >= 0.2 && fade > 0;
      flash.scale.setScalar(1 + impact * 9);
      flash.material.opacity = fade;
      sparks.visible = !reduced && flash.visible;
      sparks.material.opacity = fade;
      for (let i = 0; i < 20; i++)
        for (let e = 0; e < 2; e++)
          for (let j = 0; j < 3; j++)
            sparkPositions[i*6+e*3+j] = first.getComponent(j) + axes[i][j]*impact*(0.8+(i%3)*0.3)*(e?0.95:0.5);
      sparksGeometry.attributes.position.needsUpdate = true;
      fragmentLines.visible = fragmentRays.length > 0 && currentProgress >= 0.85;
      const fragmentContacts = fragmentLines.visible ? payload.fragments.contacts : [];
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
      if (currentProgress === 1) currentProgress = 0;
      playing = true;
      began = performance.now() - currentProgress * duration;
      frame = requestAnimationFrame(tick);
    };
    if (reduced) renderPlayback(1);
    else resumePlayback();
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
    updateMap(texels, frame) {
      if (!distributionModel.children.length) {
        for (const child of model.children) distributionModel.add(child.clone(true));
        distributionModel.traverse(object => {
          if (!object.isMesh) return;
          object.material = mapMaterial;
          object.renderOrder = 3;
          object.castShadow = object.receiveShadow = false;
        });
      }
      if (!mapTexture) {
        mapTexture = new THREE.DataTexture(texels, frame.width, frame.height);
        mapMaterial.uniforms.distribution.value = mapTexture;
      } else mapTexture.image.data = texels;
      mapTexture.needsUpdate = true;
      mapMaterial.uniforms.grid.value.set(frame.minZ, frame.maxY, frame.width * frame.step, frame.height * frame.step);
      // The render mesh and collision mesh are distinct native assets. Allow
      // a small mismatch in the front layer, never project through the hull.
      mapMaterial.uniforms.depthSpan.value.set(frame.minX, frame.maxX - frame.minX, Math.max(0.12, frame.step * 5));
      setMapVisible(true);
    },
    setMapVisible,
    syncMapVisibility,
    disposeMap() {
      mapTexture?.dispose();
      mapMaterial.dispose();
    },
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
