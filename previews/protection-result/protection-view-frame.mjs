import * as THREE from 'three';
import { mirrorZ, transformPoint } from './geometry.mjs';
import { isRunningTrack, isRunningWheel } from './frontal-map.mjs';

export function protectionProjectionPoints(data) {
  return data.collision.nodes.filter(node => node.enabled !== false && (node.behavior & 1)
    && data.parts[node.name] && !data.parts[node.name].internal
    && !isRunningTrack(node.name, data.parts[node.name]) && !isRunningWheel(node.name))
    .flatMap(node => node.positions.map(point => mirrorZ(transformPoint(point, node.transform))));
}

// Spend the grid on projected vehicle geometry, independent of empty viewport
// area, sidebar size or zoom. The snapshot retains the original camera matrix.
export function protectionViewFrame(camera, points, viewportWidth, viewportHeight, maxSamples = 40000) {
  camera.updateMatrixWorld();
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity, crossesNear = false;
  const clip = new THREE.Vector4();
  for (const point of points) {
    clip.set(...point, 1).applyMatrix4(projection);
    if (clip.w <= camera.near) { crossesNear = true; continue; }
    const u = clip.x / clip.w * 0.5 + 0.5, v = 0.5 - clip.y / clip.w * 0.5;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  let viewRect = [0, 0, 1, 1];
  if (!crossesNear && Number.isFinite(minU)) {
    const padU = Math.max(8 / Math.max(1, viewportWidth), (maxU - minU) * 0.025);
    const padV = Math.max(8 / Math.max(1, viewportHeight), (maxV - minV) * 0.025);
    const left = Math.max(0, minU - padU), top = Math.max(0, minV - padV);
    const right = Math.min(1, maxU + padU), bottom = Math.min(1, maxV + padV);
    if (right > left && bottom > top) viewRect = [left, top, right - left, bottom - top];
  }
  const pixelWidth = Math.max(1, viewportWidth * viewRect[2]), pixelHeight = Math.max(1, viewportHeight * viewRect[3]);
  const scale = Math.min(1, Math.sqrt(maxSamples / (pixelWidth * pixelHeight)), 512 / pixelWidth, 512 / pixelHeight);
  return { projection: 'view', width: Math.max(1, Math.floor(pixelWidth * scale)), height: Math.max(1, Math.floor(pixelHeight * scale)),
    viewRect, viewProjection: projection.toArray(), inverseViewProjection: projection.clone().invert().toArray(),
    cameraPosition: camera.getWorldPosition(new THREE.Vector3()).toArray(),
    forward: camera.getWorldDirection(new THREE.Vector3()).toArray(), depthRange: camera.far };
}
