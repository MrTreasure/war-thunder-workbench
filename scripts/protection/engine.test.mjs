import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createProtectionEngine,
  ENGINE_COORDINATES,
  OUTCOME_CODES,
} from "../../previews/protection-result/engine/index.mjs";
import { classifyProtection } from "../../previews/protection-result/engine/contract.mjs";
import { compileCollision } from "../../previews/protection-result/geometry.mjs";
import { analyzeKineticPath } from "../../previews/protection-result/shot.mjs";
const data = JSON.parse(
  readFileSync(new URL("../../data/protection-analysis.json", import.meta.url)),
);
const engine = createProtectionEngine(data);
test("compiled effects route hit and kill through distinct native algorithms without declaring a vehicle kill", () => {
  const rules = [{ kind: 0, state: 0, threshold: 0, bits: 0, words: [],
    payload: { effects: [{ id: 1, chance: 1 }, { id: 2, chance: 1 }], reportFlag: 3 } },
  { kind: 1, state: 0, threshold: 0, bits: 0, words: [],
    payload: { entries: [[1, 0.5], [2, 1]], reportFlag: 3 } }];
  const input = { rules, event: { kind: 0, state: 0, type: 1, damage: 1 }, seed: 0 };
  const hit = engine.resolveCompiledEffects(input);
  assert.equal(hit.mask, 6);
  assert.equal(hit.vehicleDestroyed, null);
  const kill = engine.resolveCompiledEffects({ ...input, event: { ...input.event, kind: 1 } });
  assert([2, 4].includes(kill.mask));
  assert.notEqual(kill.seed, hit.seed);
  assert.equal(kill.vehicleDestroyed, null);
  const missing = engine.resolveCompiledEffects({ ...input, event: { ...input.event, damage: 0 } });
  assert.equal(missing.selected, null);
  assert.equal(missing.seed, 0);
  assert.throws(() => engine.resolveCompiledEffects({ ...input, seed: -1 }));
  assert.equal(input.seed, 0);
});
test("resolved damage state is explicit and never infers whole-vehicle destruction", () => {
  const input = { part: { healthUnits: 65535, maxHp: 100, damage: 100 },
    crew: { total: 1, lost: 0, alive: 2, accumulated: 0, perMember: 40, minimum: 2, reserveCredit: 0 } };
  const result = engine.advanceResolvedDamage(input);
  assert.equal(result.part.healthUnits, 0);
  assert.equal(result.crew.alive, 1);
  assert.equal(result.crewDeathBranch, true);
  assert.equal(result.vehicleDestroyed, null);
  assert.equal(input.part.healthUnits, 65535);
  assert.equal(engine.capabilities.hpDamage, "local-reconstruction");
});
test("interior inspection skips external armor without requiring ammunition or penetration", () => {
  const ray = { origin: [15, 1.7, 0], direction: [-1, 0, 0] };
  const exterior = engine.inspect(ray);
  const interior = engine.inspect({ ...ray, internalOnly: true });
  assert.equal(data.parts[exterior.node].internal, false);
  assert.equal(interior.node, "cannon_breech_dm");
  assert.equal(data.parts[interior.node].internal, true);
  assert.ok(interior.distance > exterior.distance);
  assert.equal(engine.inspect({ origin: [15, 20, 0], direction: [-1, 0, 0], internalOnly: true }), null);
  assert.throws(() => engine.inspect({ ...ray, direction: [0, 0, 0] }));
});
const request = (overrides = {}) => ({
  schemaVersion: 1,
  coordinateSystem: ENGINE_COORDINATES,
  vehicleId: data.vehicleId,
  ammoId: "120mm_dm23",
  distanceM: 500,
  targetState: "fresh",
  ray: { origin: [15, 1.5, 0], direction: [-1, 0, 0] },
  ...overrides,
});
test("the unified engine preserves the existing solver across both rounds and 40 real rays", () => {
  const nodes = compileCollision(data.collision.nodes);
  for (let i = 0; i < 40; i++) {
    const a = i * 2.399963229728653,
      origin = [12 * Math.cos(a), 0.5 + (i % 11) * 0.18, 12 * Math.sin(a)];
    const direction = [0.2 * ((i % 7) - 3), 1.2, 0.2 * ((i % 5) - 2)].map((n, j) => n - origin[j]);
    const input = request({
      ammoId: i % 2 ? "120mm_dm13" : "120mm_dm23",
      distanceM: 10 + i * 40,
      ray: { origin, direction },
    });
    const result = engine.evaluate(input);
    assert.deepEqual(
      result.analysis,
      analyzeKineticPath({
        nodes,
        parts: data.parts,
        rules: data.rules,
        shell: data.shells.find((s) => s.id === input.ammoId),
        distance: input.distanceM,
        origin,
        direction,
      }),
    );
    assert.deepEqual(structuredClone(result), result);
    assert(result.events.every((e, index) => e.sequence === index));
    assert(result.events.every((e) => !["damaged", "destroyed", "killed"].includes(e.type)));
  }
});
test("compiled data and returned results cannot contaminate later shots", () => {
  const source = structuredClone(data),
    local = createProtectionEngine(source),
    before = local.evaluate(request());
  source.parts.engine_dm.kinetic.thickness = 0;
  source.shells.length = 0;
  const changed = local.evaluate(request());
  changed.analysis.layers[0].contact.point[0] = 999;
  assert.deepEqual(local.evaluate(request()), before);
  assert.equal(local.capabilities.hpDamage, "local-reconstruction");
  assert.equal(local.capabilities.persistentDamage, "local-reconstruction");
  assert.throws(() => local.capabilities.kineticAmmoIds.push("invented"));
  const other = { ...data, vehicleId: "fixture-other-vehicle" };
  assert.deepEqual(
    createProtectionEngine(other).evaluate(request({ vehicleId: other.vehicleId })).analysis,
    before.analysis,
  );
});
test("unsupported state, mismatched model/coordinates/schema and invalid rays are explicit errors", () => {
  for (const [overrides, code] of [
    [{ targetState: "damaged" }, "UNSUPPORTED_TARGET_STATE"],
    [{ vehicleId: "other" }, "VEHICLE_MISMATCH"],
    [{ coordinateSystem: "three-world" }, "COORDINATE_MISMATCH"],
    [{ schemaVersion: 2 }, "SCHEMA_MISMATCH"],
    [{ ray: { origin: [0, 0, 0], direction: [0, 0, 0] } }, "INVALID_VECTOR"],
    [{ ammoId: "unknown" }, "UNKNOWN_AMMUNITION"],
    [{ distanceM: -1 }, "INVALID_DISTANCE"],
    [{ experiments: { hpDamage: true } }, "UNSUPPORTED_EXPERIMENT"],
  ])
    assert.throws(
      () => engine.evaluate(request(overrides)),
      (e) => e.code === code,
    );
  const unsupported = data.shells.find((s) => !s.penetrationTable.length);
  assert.equal(engine.evaluate(request({ ammoId: unsupported.id })).analysis.status, "unsupported");
  assert.equal(engine.ballistics({ ammoId: unsupported.id, distanceM: 500 }).penetrationMm, null);
});
test("grid cells use exactly the same conditions and solver as point evaluation", async () => {
  const grid = {
    width: 5,
    height: 3,
    corner: [-1, 0.05, -0.08],
    dx: [0, 0, 0.16],
    dy: [0, -0.1, 0],
    criterion: "path",
  };
  const input = request();
  let count = 0;
  for await (const chunk of engine.sampleGrid(input, grid, { pause: async () => {} })) {
    for (let r = 0; r < chunk.rows; r++)
      for (let x = 0; x < grid.width; x++) {
        const direction = grid.corner.map(
          (v, j) =>
            v +
            (grid.dx[j] * (x + 0.5)) / grid.width +
            (grid.dy[j] * (chunk.row + r + 0.5)) / grid.height,
        );
        const point = engine.evaluate({ ...input, ray: { origin: input.ray.origin, direction } });
        assert.equal(
          chunk.values[r * grid.width + x],
          OUTCOME_CODES[classifyProtection(point.analysis, "path")],
        );
        count++;
      }
  }
  assert.equal(count, 15);
});
test("experiments have separate events and never alter the authoritative primary path", async () => {
  const input = request({ experiments: { fragmentGeometry: { enabled: true } } });
  const primary = engine.evaluate(input),
    simulated = await engine.simulate(input, { pause: async () => {} });
  assert.deepEqual(simulated.analysis, primary.analysis);
  assert.deepEqual(simulated.events, primary.events);
  const experiment = simulated.experiments.fragmentGeometry;
  assert.equal(experiment.basis, "geometric-illustration");
  assert.equal(experiment.result.nativeDamageVerified, false);
  assert(
    experiment.events.every(
      (e) => e.damageState === "not-evaluated" && e.type === "fragment-reference-contact",
    ),
  );
  assert.equal(await engine.simulate(input, { cancelled: () => true }), null);
  let cancelled = false;
  assert.equal(
    await engine.simulate(input, {
      cancelled: () => cancelled,
      onProgress: () => {
        cancelled = true;
      },
    }),
    null,
  );
  let chunks = 0;
  for await (const _chunk of engine.sampleGrid(
    request(),
    { width: 3, height: 9, corner: [-1, 0, 0], dx: [0, 0, 0.1], dy: [0, 0.1, 0] },
    {
      cancelled: () => cancelled,
      pause: async () => {
        cancelled = true;
      },
    },
  ))
    chunks++;
  assert.equal(chunks, 0);
  cancelled = false;
  const iterator = engine.sampleGrid(
    request(),
    { width: 3, height: 9, corner: [-1, 0, 0], dx: [0, 0, 0.1], dy: [0, 0.1, 0] },
    { cancelled: () => cancelled, pause: async () => {} },
  );
  assert.equal((await iterator.next()).done, false);
  cancelled = true;
  assert.equal((await iterator.next()).done, true);
});
test("Worker adapter isolates map cancellation, cancels old shots and invalidates jobs on reinitialization", async (t) => {
  const previous = globalThis.self,
    messages = [];
  globalThis.self = { postMessage: (m) => messages.push(m) };
  t.after(() => {
    globalThis.self = previous;
  });
  await import("../../previews/protection-result/analysis-worker.js");
  const send = (data) => self.onmessage({ data });
  await send({ type: "init", data });
  const hit = {
    type: "hit",
    id: 1,
    revision: 1,
    shot: true,
    shell: "120mm_dm23",
    distance: 500,
    origin: [15, 1.5, 0],
    direction: [-1, 0, 0],
  };
  let pending = send(hit);
  await send({ type: "cancel", scope: "map" });
  await pending;
  assert(messages.some((m) => m.type === "hit" && m.id === 1));
  pending = send({ ...hit, id: 2 });
  await send({ type: "cancel" });
  await pending;
  assert(!messages.some((m) => m.type === "hit" && m.id === 2));
  pending = send({ ...hit, id: 3 });
  await send({ type: "init", data: { ...data, vehicleId: "replacement" } });
  await pending;
  assert(!messages.some((m) => m.type === "hit" && m.id === 3));
  await send({ type: "power", id: 4, shell: hit.shell, distance: 500 });
  assert.equal(
    messages.find((m) => m.type === "power").penetrationMm,
    engine.ballistics({ ammoId: hit.shell, distanceM: 500 }).penetrationMm,
  );
  assert(!messages.some((m) => m.type === "error"));
});

test("frontal distribution ignores camera rays, keeps first-surface depth, and changes with the selected ammunition and range", async (t) => {
  const previous = globalThis.self, messages = [];
  globalThis.self = { postMessage: message => messages.push(message) };
  t.after(() => { globalThis.self = previous; });
  // Two small parallel plates, with thickness chosen to straddle the range
  // and ammunition thresholds of the test rounds in the existing fixture.
  const template = data.parts.body_shield_dm;
  const nodes = [2, 1].map((x, index) => ({ name: `plate${index}`, kind: "Mesh", behavior: 1,
    transform: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]],
    positions: [[x, 0, 0], [x, 0.04, 0], [x, 0, 0.04], [x, 0.04, 0.04]], indices: [0, 1, 2, 2, 1, 3] }));
  const parts = Object.fromEntries(nodes.map((node, index) => [node.name, {
    ...template, kinetic: { ...template.kinetic, thickness: index ? 0.1 : 390 },
  }]));
  // Rebind the cached module's adapter to this test's message sink.
  await import("../../previews/protection-result/analysis-worker.js?frontal-regression");
  const send = message => self.onmessage({ data: message });
  await send({ type: "init", data: { ...data, collision: { nodes }, parts } });
  async function map(revision, shell, distance, cameraFields = {}) {
    await send({ type: "map", revision, shell, distance, criterion: "path", ...cameraFields });
    const chunks = messages.filter(event => event.type === "map" && event.revision === revision);
    assert(chunks.length > 0);
    const { frame } = chunks[0];
    assert.equal(chunks.at(-1).completed, frame.height);
    assert.equal(chunks.at(-1).done, true);
    const result = Array.from(chunks.at(-1).texels);
    const marked = result.filter((_byte, index) => index % 4 === 0 && result[index]).length;
    const center = (((frame.height - 1) / 2) * frame.width + (frame.width - 1) / 2) * 4;
    assert.equal(marked, 25, "the background around the plates must remain uncolored");
    assert.deepEqual(result.slice(center + 1, center + 3), [255, 255], "front depth must be the first plate at +X, never the rear one");
    return { frame, result, centerCode: result[center] };
  }
  const frontal = await map(11, "120mm_dm23", 500);
  assert.equal((await map(10, "120mm_dm23", 500, { criterion: "armor" })).centerCode,
    OUTCOME_CODES.unknown, "plate-only geometry cannot prove entry into a vehicle interior");
  const rearView = await map(12, "120mm_dm23", 500, { origin: [-100, 8, 2], corner: [1, 0, 0], dx: [0, 1, 0], width: 1, height: 1 });
  assert.deepEqual(rearView, frontal);
  assert.equal(frontal.centerCode, OUTCOME_CODES.penetrated);
  assert.equal((await map(13, "120mm_dm13", 500)).centerCode, OUTCOME_CODES.stopped);
  assert.equal((await map(14, "120mm_dm23", 2000)).centerCode, OUTCOME_CODES.stopped);

  // A track in front must remain unpainted even with paintable armor behind it.
  const track = { ...nodes[0], name: "running_gear_fixture",
    positions: nodes[0].positions.map(([_x, y, z]) => [3, y, z / 2]) };
  const maskedParts = { ...parts, [track.name]: { ...template, group: "tracks" } };
  await send({ type: "init", data: { ...data, collision: { nodes: [...nodes, track] }, parts: maskedParts } });
  await send({ type: "map", revision: 15, shell: "120mm_dm23", distance: 500, criterion: "path" });
  const chunks = messages.filter(event => event.type === "map" && event.revision === 15);
  const { frame } = chunks[0];
  const mask = Array.from(chunks.at(-1).texels);
  const codeAt = (y, z) => mask[(Math.floor((frame.maxY - y) / frame.step) * frame.width +
    Math.floor((z - frame.minZ) / frame.step)) * 4];
  assert.equal(codeAt(0.02, 0.004), 0, "a running track hides paint on itself and the plate behind it");
  assert.equal(codeAt(0.02, 0.034), OUTCOME_CODES.penetrated, "nearby exposed armor remains painted");
  assert(!messages.some(event => event.type === "error"));
});
