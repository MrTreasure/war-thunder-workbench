import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createShotTimeline, shotTimelineState } from "../../previews/protection-result/shot-timeline.mjs";
import { playbackState } from "../../previews/protection-result/playback.mjs";
import { createAnalysisVisuals } from "../../previews/protection-result/analysis-visuals.js";
import { batchInterior } from "../../previews/protection-result/render-models.js";

function fixture() {
  return {
    first: { point: [0, 0, 2], distance: 10 },
    trajectory: { entry: [0, 0, 2], end: [0, 0, 12], entryDistanceM: 10, endDistanceM: 20 },
    analysis: { layers: [
      { node: "front", exitContact: { distance: 12, point: [0, 0, 4] } },
      { node: "rear", exitContact: { distance: 19, point: [0, 0, 11] } },
    ] },
    events: [{ type: "component-contact", partId: "engine", distanceM: 16 }],
    damage: { beforeParts: { engine: { fraction: 1 } }, parts: { engine: { fraction: 0 } }, changes: [{ id: "engine", before: 65535, after: 0 }] },
    fragments: {
      sources: [{ index: 0, node: "front", point: [0, 0, 4] }, { index: 1, node: "rear", point: [0, 0, 11] }],
      contacts: ["crew", "engine"],
      rays: [
        { section: 0, sourceIndex: 0, start: [0, 0, 4], end: [0, 0, 8], contacts: [{ node: "crew", point: [0, 0, 5], distance: 1 }, { node: "engine", point: [0, 0, 7], distance: 3 }] },
        { section: 1, sourceIndex: 1, start: [0, 0, 11], end: [0, 0, 15], contacts: [] },
      ],
    },
  };
}

test("each source starts at its armor exit; rays grow continuously before 85%", () => {
  const payload = fixture(), before = structuredClone(payload), timeline = createShotTimeline(payload);
  const [front, rear] = timeline.rays;
  assert.equal(front.startTime, timeline.primaryTime(12));
  assert.equal(rear.startTime, timeline.primaryTime(19));
  const mid = front.startTime + (front.endTime - front.startTime) / 2;
  const state = shotTimelineState(timeline, mid);
  assert(mid < 0.85);
  assert(Math.abs(state.fragmentProgress[0] - 0.5) < 1e-9);
  assert.equal(state.fragmentProgress[1], 0);
  assert.deepEqual(state.fragmentContacts, ["crew"]);
  assert.deepEqual(shotTimelineState(timeline, front.startTime - 0.0001).fragmentContacts, []);
  assert(timeline.fragmentEnd <= 0.98 + 1e-9);
  assert.deepEqual(shotTimelineState(timeline, 1).fragmentProgress, [1, 1]);
  assert.deepEqual(payload, before, "compiling and seeking must not mutate authoritative state");
});

test("contacts advance along each ray and backward seeking is deterministic", () => {
  const payload = fixture(), timeline = createShotTimeline(payload);
  const [crew, engine] = timeline.rays[0].contacts;
  assert.deepEqual(playbackState(payload, crew.time - 1e-5, timeline).fragmentContacts, []);
  assert.deepEqual(playbackState(payload, crew.time, timeline).fragmentContacts, ["crew"]);
  assert.deepEqual(playbackState(payload, engine.time, timeline).fragmentContacts, ["crew", "engine"]);
  const early = playbackState(payload, 0.3, timeline);
  playbackState(payload, 1, timeline);
  assert.deepEqual(playbackState(payload, 0.3, timeline), early);
  assert.deepEqual(playbackState(payload, 0, timeline).internals, []);
  assert.equal(payload.damage.parts.engine.fraction, 0);
});

test("legacy endpoints and aggregate-only contacts retain honest fallback timing", () => {
  const payload = fixture();
  payload.fragments = { source: { index: 0, point: [0, 0, 4] }, contacts: ["crew", "unmapped"], rays: [
    { start: [0, 0, 4], end: [0, 0, 6], node: "crew" },
    { start: [0, 0, 4], end: [0, 0, 10] },
  ] };
  const timeline = createShotTimeline(payload), first = timeline.rays[0];
  assert.deepEqual(shotTimelineState(timeline, first.endTime - 1e-5).fragmentContacts, []);
  assert.deepEqual(shotTimelineState(timeline, first.endTime).fragmentContacts, ["crew"]);
  assert.deepEqual(shotTimelineState(timeline, timeline.fragmentEnd).fragmentContacts, ["crew", "unmapped"]);
  assert.equal(shotTimelineState(timeline, 1).fragmentContactTiming, "aggregate-fallback");
  assert.equal(shotTimelineState(timeline, first.endTime).fragmentProgress[1] < 1, true);
});

test("missing sources use ray starts; zero-length trajectories and out-of-segment contacts stay finite", () => {
  const payload = fixture();
  delete payload.fragments.sources;
  assert(createShotTimeline(payload).rays[0].startTime < createShotTimeline(payload).rays[1].startTime);
  payload.trajectory.end = payload.trajectory.entry;
  payload.trajectory.endDistanceM = 10;
  payload.fragments.rays = [{ start: [0, 0, 2], end: [0, 0, 2], contacts: [{ node: "outside", distance: 4 }] }];
  const timeline = createShotTimeline(payload);
  for (const progress of [-1, 0, 0.2, 1, 2, NaN]) {
    const state = playbackState(payload, progress, timeline);
    assert(Number.isFinite(state.distance));
    assert(state.fragmentProgress.every(Number.isFinite));
  }
  assert.deepEqual(timeline.rays[0].contacts, []);
  delete payload.fragments;
  assert.deepEqual(playbackState(payload, 1).fragmentContacts, []);
});

function harness(t, reduced = false) {
  let next = 1;
  const callbacks = new Map();
  for (const [key, value] of Object.entries({
    requestAnimationFrame: (fn) => { const id = next++; callbacks.set(id, fn); return id; },
    cancelAnimationFrame: (id) => callbacks.delete(id),
    matchMedia: () => ({ matches: reduced }),
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  const root = new THREE.Group();
  for (const name of ["crew", "engine"]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.userData.protectionPart = name;
    root.add(mesh);
  }
  const interior = batchInterior(root, { crew: { group: "crew" }, engine: { group: "power_block" } });
  const scene = new THREE.Scene(), effectScene = new THREE.Scene(), states = [];
  let draws = 0, mapDisposals = 0;
  const visuals = createAnalysisVisuals({
    data: { collision: { nodes: [] }, parts: {} }, model: new THREE.Group(), interior, scene, effectScene,
    frontalMapDisplay: { setVisible() {}, dispose() { mapDisposals++; } },
    draw: () => { draws++; }, drawEffects() {}, onPlayback: (state) => states.push(state),
  });
  const object = (kind) => effectScene.children.find((o) => o.userData.shotEffect === kind);
  return { visuals, interior, scene, effectScene, states, callbacks, object,
    get draws() { return draws; }, get mapDisposals() { return mapDisposals; } };
}

test("renderer mirrors once, reuses buffers on seek/replay, preserves cumulative HP and contact emphasis", (t) => {
  const h = harness(t), payload = fixture(), snapshot = structuredClone(payload);
  h.visuals.damage(payload.damage.parts);
  const cumulative = h.interior.mesh.geometry.attributes.color.array.slice();
  h.visuals.shoot(payload, [0, 0, 1]);
  const fragment = h.object("secondary-fragments"), trail = h.object("primary");
  const attribute = fragment.geometry.attributes.position, trailAttribute = trail.geometry.attributes.position;
  const timeline = createShotTimeline(payload), ray = timeline.rays[0];
  h.visuals.seek(ray.startTime + (ray.endTime - ray.startTime) / 2);
  assert.equal(fragment.visible, true);
  assert.equal(attribute.array[2], -4);
  assert(Math.abs(attribute.array[5] - -6) < 1e-6);
  assert.equal(attribute.array[8], -11);
  assert.equal(attribute.array[11], -11, "later source has not grown yet");
  h.visuals.seek(1);
  assert.notDeepEqual(h.interior.mesh.geometry.attributes.color.array, cumulative);
  h.visuals.seek(0);
  assert.notDeepEqual(h.interior.mesh.geometry.attributes.color.array, cumulative, "beforeParts supplies pre-shot display HP");
  assert.equal(fragment.visible, false);
  h.visuals.replay();
  assert.equal(fragment.geometry.attributes.position, attribute);
  assert.equal(trail.geometry.attributes.position, trailAttribute);
  h.visuals.seek(1);
  assert.deepEqual([...attribute.array.slice(0, 6)], [0, 0, -4, 0, 0, -8]);
  h.visuals.seek(0.98);
  const draws = h.draws;
  h.visuals.seek(0.99);
  assert.equal(h.draws, draws, "unchanged contact sets do not redraw the vehicle scene");
  assert.equal(fragment.material.depthTest, false);
  assert.notEqual(trail.material.color.getHex(), fragment.material.color.getHex());
  assert.notEqual(h.object("decorative-impact").material.color.getHex(), fragment.material.color.getHex());
  assert.deepEqual(payload, snapshot);
  h.visuals.clear();
  assert.deepEqual(h.interior.mesh.geometry.attributes.color.array, cumulative, "clearing replay restores committed HP");
  assert.equal(h.callbacks.size, 0);
  assert.equal(fragment.visible, false);
  h.visuals.dispose();
});

test("pause/seek/resume use one frame; reduced motion settles without particles or animation", (t) => {
  const h = harness(t), payload = fixture();
  h.visuals.shoot(payload, [0, 0, 1]);
  assert.equal(h.callbacks.size, 1);
  h.visuals.togglePlayback();
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.states.at(-1).playing, false);
  h.visuals.seek(0.45);
  h.visuals.togglePlayback();
  assert.equal(h.callbacks.size, 1);
  assert.equal(h.states.at(-1).progress, 0.45);
  const tick = h.callbacks.values().next().value;
  h.callbacks.clear();
  tick(performance.now() + 2300);
  assert.equal(h.states.at(-1).progress, 1);
  assert.equal(h.states.at(-1).playing, false);
  assert.equal(h.callbacks.size, 0);
  h.visuals.dispose();
});

test("reduced motion, teardown and buffer growth release only owned resources", (t) => {
  const h = harness(t, true), payload = fixture();
  h.visuals.shoot(payload, [0, 0, 1]);
  const fragments = h.object("secondary-fragments");
  assert.equal(h.states.at(-1).progress, 1);
  assert.equal(h.callbacks.size, 0);
  for (const object of h.effectScene.children.filter((o) => o.userData.shotEffect === "decorative-impact")) assert.equal(object.visible, false);
  h.visuals.seek(0.3);
  h.visuals.togglePlayback();
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.states.at(-1).progress, 1);
  let releases = 0, interiorReleases = 0;
  fragments.geometry.addEventListener("dispose", () => releases++);
  h.interior.mesh.geometry.addEventListener("dispose", () => interiorReleases++);
  payload.fragments.rays.push(structuredClone(payload.fragments.rays[0]));
  h.visuals.shoot(payload, [0, 0, 1]);
  assert.equal(releases, 1, "growing storage releases the old GPU buffer");
  payload.fragments.rays.length = 1;
  const attribute = fragments.geometry.attributes.position;
  h.visuals.shoot(payload, [0, 0, 1]);
  assert.equal(fragments.geometry.attributes.position, attribute);
  assert.equal(fragments.geometry.drawRange.count, 2, "smaller shots hide unused capacity");
  h.visuals.disposeMap();
  h.visuals.dispose();
  assert.equal(releases, 2);
  assert.equal(h.mapDisposals, 1);
  assert.equal(interiorReleases, 0);
  assert.equal(h.effectScene.children.length, 0);
  assert.equal(h.scene.children.length, 0);
});

function reflectedFixture(firstPlate = false) {
  const payload = fixture();
  delete payload.fragments;
  if (firstPlate) {
    payload.trajectory.end = [...payload.first.point];
    payload.trajectory.endDistanceM = payload.trajectory.entryDistanceM;
  }
  payload.damage.reflection = {
    start: [...payload.trajectory.end], end: [2, 0, payload.trajectory.end[2] - 2],
    direction: [Math.SQRT1_2, 0, -Math.SQRT1_2], basis: "local-specular-reflection",
  };
  return payload;
}

test("reflected main projectile follows the supplied segment continuously, including first-plate ricochets", (t) => {
  const h = harness(t);
  for (const firstPlate of [false, true]) {
    const payload = reflectedFixture(firstPlate), original = structuredClone(payload), timeline = createShotTimeline(payload);
    const { startTime, endTime } = timeline.reflection;
    assert.equal(startTime, timeline.primaryEnd);
    h.visuals.shoot(payload, [0, 0, 1]);
    const trail = h.object("primary"), projectile = h.effectScene.children.find((o) => o.userData.shotEffect === "primary" && o.isMesh);
    const attribute = trail.geometry.attributes.position;
    h.visuals.seek(startTime);
    assert.deepEqual(projectile.position.toArray(), payload.damage.reflection.start.map((v, i) => i === 2 ? -v : v));
    h.visuals.seek((startTime + endTime) / 2);
    assert.equal(projectile.visible, true);
    const expected = payload.damage.reflection.start.map((v, i) => (v + payload.damage.reflection.end[i]) / 2 * (i === 2 ? -1 : 1));
    for (let i = 0; i < 3; i++) assert(Math.abs(projectile.position.getComponent(i) - expected[i]) < 1e-8);
    assert.equal(trail.geometry.drawRange.count, 4);
    assert.deepEqual([...attribute.array.slice(6, 9)], payload.damage.reflection.start.map((v, i) => i === 2 ? -v : v));
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(projectile.quaternion).toArray();
    assert(Math.abs(direction[2] - Math.SQRT1_2) < 1e-8, "reflection direction is mirrored once");
    h.visuals.togglePlayback();
    assert.equal(h.callbacks.size, 1);
    h.visuals.togglePlayback();
    assert.equal(h.callbacks.size, 0);
    h.visuals.seek(1);
    assert.equal(projectile.visible, false);
    h.visuals.seek(0.1);
    assert.equal(h.states.at(-1).reflectionProgress, 0);
    h.visuals.replay();
    assert.equal(trail.geometry.attributes.position, attribute);
    assert.deepEqual(payload, original);
  }
  h.visuals.dispose();
});

test("without engine reflection no reflected segment is fabricated", (t) => {
  const h = harness(t), payload = fixture();
  payload.damage.ricochet = true;
  assert.equal(createShotTimeline(payload).reflection, null);
  h.visuals.shoot(payload, [0, 0, 1]);
  h.visuals.seek(1);
  assert.equal(h.object("primary").geometry.drawRange.count, 3);
  h.visuals.dispose();
});

function damageFixture() {
  const payload = fixture();
  payload.damage.beforeParts = { engine: { healthUnits: 65535, fraction: 1, hp: 100, maxHp: 100, fire: false } };
  payload.damage.parts = { engine: { healthUnits: 15535, fraction: 15535 / 65535, hp: 100 * 15535 / 65535, maxHp: 100, fire: true } };
  // Engine order is intentionally different from illustrative arrival order.
  payload.damage.events = [
    { type: "part-damage", partId: "engine", mechanism: "primary", distance: 19, before: 65535, after: 45535, position: [0, 0, 11] },
    { type: "part-damage", partId: "engine", mechanism: "fragment", rayIndex: 0, sourceIndex: 0, distance: 1, before: 45535, after: 15535, position: [0, 0, 5] },
    { type: "fire", partId: "engine", mechanism: "fragment", rayIndex: 0, distance: 1, position: [0, 0, 5] },
    { type: "component-explosion", partId: "engine", mechanism: "primary", distance: 19, position: [0, 0, 11] },
  ];
  return payload;
}

test("display HP follows recorded deltas at arrivals without regressing or mutating cumulative snapshots", () => {
  const payload = damageFixture(), original = structuredClone(payload), timeline = createShotTimeline(payload);
  const fragmentAt = timeline.rays[0].startTime + (timeline.rays[0].endTime - timeline.rays[0].startTime) / 4;
  assert.equal(playbackState(payload, 0, timeline).displayDamageParts.engine.healthUnits, 65535);
  assert.equal(playbackState(payload, fragmentAt, timeline).displayDamageParts.engine.healthUnits, 35535);
  assert.equal(playbackState(payload, fragmentAt, timeline).displayDamageParts.engine.fire, true);
  assert.equal(playbackState(payload, timeline.primaryTime(19), timeline).displayDamageParts.engine.healthUnits, 15535);
  assert.equal(playbackState(payload, fragmentAt - 1e-5, timeline).displayDamageParts.engine.fire, false);
  assert.deepEqual(playbackState(payload, 1, timeline).displayDamageParts, payload.damage.parts);
  assert.deepEqual(payload, original);
});

test("beforeParts plus legacy changes applies only supplied total at reached contact; missing beforeParts uses final fallback", () => {
  const payload = damageFixture();
  delete payload.damage.events;
  payload.damage.changes = [{ id: "engine", before: 65535, after: 15535, mechanisms: ["primary"] }];
  const timeline = createShotTimeline(payload), arrival = timeline.primaryTime(16);
  assert.equal(playbackState(payload, arrival - 1e-5, timeline).displayDamageParts.engine.fraction, 1);
  assert.equal(playbackState(payload, arrival, timeline).displayDamageParts.engine.healthUnits, 15535);
  delete payload.damage.beforeParts;
  assert.deepEqual(playbackState(payload, 0).displayDamageParts, payload.damage.parts);
});

test("clearing display HP reveals newer authoritative state; replay does not overwrite it", (t) => {
  const h = harness(t), payload = damageFixture();
  h.visuals.damage(payload.damage.parts);
  h.visuals.shoot(payload, [0, 0, 1]);
  h.visuals.seek(0);
  const before = h.interior.mesh.geometry.attributes.color.array.slice();
  h.visuals.damage({ engine: { fraction: 0 } });
  assert.deepEqual(h.interior.mesh.geometry.attributes.color.array, before, "incoming authority does not replace replay display");
  h.visuals.seek(1);
  h.visuals.seek(0);
  assert.deepEqual(h.interior.mesh.geometry.attributes.color.array, before);
  h.visuals.clear();
  assert.notDeepEqual(h.interior.mesh.geometry.attributes.color.array, before);
  h.interior.damage({ engine: { fraction: 0 } });
  const cumulative = h.interior.mesh.geometry.attributes.color.array.slice();
  h.visuals.replay();
  assert.deepEqual(h.interior.mesh.geometry.attributes.color.array, cumulative, "clear removed replay without overwriting authority");
  h.visuals.dispose();
});

test("only supplied fire/explosion events create short symbols, with seek/replay, reuse and disposal", (t) => {
  const h = harness(t), payload = damageFixture();
  payload.damage.events.push({ ...payload.damage.events[3], type: "ammo-explosion" });
  const timeline = createShotTimeline(payload), original = structuredClone(payload);
  h.visuals.shoot(payload, [0, 0, 1]);
  const fire = h.object("fire"), burst = h.object("component-explosion"), ammo = h.object("ammo-explosion");
  assert(fire && burst && ammo);
  const flame = timeline.effects.find((effect) => effect.type === "fire");
  h.visuals.seek(flame.time - 1e-5);
  assert.equal(fire.visible, false);
  h.visuals.seek(flame.time + 0.01);
  assert.equal(fire.visible, true);
  assert.deepEqual(fire.position.toArray(), [0, 0, -5]);
  h.visuals.seek(flame.endTime + 1e-5);
  assert.equal(fire.visible, false, "one-shot fire cue does not imply continuing combustion");
  const explosion = timeline.effects.find((effect) => effect.type === "component-explosion");
  h.visuals.seek(explosion.time + 0.01);
  assert.equal(burst.visible, true);
  assert.equal(ammo.visible, true);
  h.visuals.seek(0);
  assert.equal(burst.visible, false);
  h.visuals.replay();
  assert.equal(h.object("fire"), fire);
  let releases = 0;
  fire.material.addEventListener("dispose", () => releases++);
  h.visuals.shoot(fixture(), [0, 0, 1]);
  h.visuals.seek(0.6);
  assert.equal(fire.visible, false);
  assert.equal(burst.visible, false);
  assert.deepEqual(payload, original);
  h.visuals.dispose();
  assert.equal(releases, 1);
});

test("reduced motion suppresses computed effect symbols and displays final reflected trail", (t) => {
  const h = harness(t, true), payload = damageFixture();
  payload.damage.reflection = reflectedFixture().damage.reflection;
  h.visuals.shoot(payload, [0, 0, 1]);
  const time = createShotTimeline(payload).effects[0].time;
  h.visuals.seek(time + 0.01);
  assert.equal(h.object("fire").visible, false);
  h.visuals.replay();
  assert.equal(h.callbacks.size, 0);
  assert.equal(h.states.at(-1).progress, 1);
  assert.equal(h.states.at(-1).reflectionProgress, 1);
  h.visuals.dispose();
});
