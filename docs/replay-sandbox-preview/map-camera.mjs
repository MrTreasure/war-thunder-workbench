export const MIN_MAP_ZOOM = 1;
export const MAX_MAP_ZOOM = 4;
export const defaultMapCamera = () => ({ zoom: MIN_MAP_ZOOM, panX: 0, panY: 0 });

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

export function mapWheelZoom(zoom, delta, deltaMode, height, pinching) {
  const pixels = delta * (deltaMode === 1 ? 16 : deltaMode === 2 ? height : 1);
  return zoom * Math.exp(-clamp(pixels,-160,160) * (pinching ? .012 : .004));
}

export function mapProjection(crop, width, height, camera) {
  const cropWidth = crop[2] - crop[0], cropHeight = crop[3] - crop[1];
  const baseScale = Math.min(width / cropWidth, height / cropHeight);
  const scale = baseScale * camera.zoom;
  const visibleWidth = Math.min(width,scale), visibleHeight = Math.min(height,scale);
  const left = (width - visibleWidth) / 2, top = (height - visibleHeight) / 2;
  const limitX = Math.max(0,scale-width), limitY = Math.max(0,scale-height);
  const baseX = clamp(width/2-(crop[0]+cropWidth/2)*scale,left-limitX,left);
  const baseY = clamp(height/2-(crop[1]+cropHeight/2)*scale,top-limitY,top);
  const originX = clamp(baseX+camera.panX,left-limitX,left);
  const originY = clamp(baseY+camera.panY,top-limitY,top);
  const panX = originX-baseX, panY = originY-baseY;
  return { left, top, visibleWidth, visibleHeight, scale, panX, panY,
    originX, originY };
}

export function zoomMap(crop, width, height, camera, zoom, anchorX = width/2, anchorY = height/2) {
  const nextZoom = clamp(zoom, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
  if (nextZoom === camera.zoom) return camera;
  if (nextZoom === MIN_MAP_ZOOM) return defaultMapCamera();
  const current = mapProjection(crop,width,height,camera);
  const pointX = clamp(anchorX,current.left,current.left+current.visibleWidth);
  const pointY = clamp(anchorY,current.top,current.top+current.visibleHeight);
  const next = mapProjection(crop,width,height,{zoom:nextZoom,panX:0,panY:0});
  return {zoom:nextZoom,
    panX:pointX-next.originX-(pointX-current.originX)*next.scale/current.scale,
    panY:pointY-next.originY-(pointY-current.originY)*next.scale/current.scale};
}
