import assert from 'node:assert/strict';
import test from 'node:test';
import {defaultMapCamera,mapProjection,mapWheelZoom,zoomMap} from './map-camera.mjs';

const crop = [.25,.1,.75,.9];

test('zoom keeps the viewed point at the pointer and expands into spare canvas width', () => {
  const width = 800, height = 520, anchorX = 345, anchorY = 132;
  const initial = mapProjection(crop,width,height,defaultMapCamera());
  const zoomed = mapProjection(crop,width,height,zoomMap(crop,width,height,defaultMapCamera(),2,anchorX,anchorY));
  assert.equal(zoomed.scale,initial.scale*2);
  assert.ok(initial.visibleWidth < width);
  assert.equal(zoomed.visibleWidth,width);
  assert.equal(zoomed.visibleHeight,height);
  assert.ok(Math.abs((anchorX-initial.originX)/initial.scale-(anchorX-zoomed.originX)/zoomed.scale)<1e-10);
  assert.ok(Math.abs((anchorY-initial.originY)/initial.scale-(anchorY-zoomed.originY)/zoomed.scale)<1e-10);
});

test('panning is constrained to the map and zooming down resets the camera', () => {
  const width = 640, height = 480, camera = {zoom:4,panX:5000,panY:-5000};
  const frame = mapProjection(crop,width,height,camera);
  assert.equal(frame.originX,frame.left);
  assert.ok(Math.abs(frame.originY+frame.scale-frame.top-frame.visibleHeight)<1e-10);
  assert.deepEqual(zoomMap(crop,width,height,camera,0),defaultMapCamera());
  assert.equal(zoomMap(crop,width,height,defaultMapCamera(),100).zoom,4);
});

test('the sides of the mission view show off-mission terrain before magnifying', () => {
  const frame = mapProjection([.3,.3,.7,.7],720,480,defaultMapCamera());
  assert.equal(frame.visibleWidth,720);
  assert.ok((0-frame.originX)/frame.scale < .3);
  assert.ok((720-frame.originX)/frame.scale > .7);
});

test('plain wheel and pinch both zoom around the supplied point', () => {
  const height = 480;
  assert.ok(mapWheelZoom(1,-100,0,height,false) > 1);
  assert.ok(mapWheelZoom(2,100,0,height,false) < 2);
  assert.ok(mapWheelZoom(1,-10,0,height,true) > mapWheelZoom(1,-10,0,height,false));
  assert.equal(mapWheelZoom(2,3,1,height,false),mapWheelZoom(2,48,0,height,false));
});
