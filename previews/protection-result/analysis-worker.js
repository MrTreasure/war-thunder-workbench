import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from "./engine/index.mjs";
// Transport adapter only. Geometry, ballistics, grid sampling and experiments
// are implemented by the same DOM-free engine used in Node regression tests.
let engine,
  generation = 0,
  shotGeneration = 0;
function request(message, active) {
  return {
    schemaVersion: ENGINE_SCHEMA,
    coordinateSystem: ENGINE_COORDINATES,
    vehicleId: active.capabilities.vehicleId,
    ammoId: message.shell,
    distanceM: message.distance,
    targetState: "fresh",
    ray: { origin: message.origin, direction: message.direction ?? message.corner },
    experiments: {
      fragmentGeometry: {
        enabled: !!(message.shot && message.fragments),
        sourceIndex: message.fragmentSourceIndex ?? null,
      },
    },
  };
}
const colors = [
  [0, 0, 0, 0],
  [65, 255, 24, 155],
  [255, 59, 40, 145],
  [169, 185, 200, 125],
];
self.onmessage = async ({ data: message }) => {
  try {
    if (message.type === "init") {
      generation++;
      shotGeneration++;
      engine = null;
      engine = createProtectionEngine(message.data, { datasetId: message.datasetId ?? null });
      self.postMessage({ type: "ready", engine: engine.capabilities });
      return;
    }
    if (message.type === "cancel") {
      if (message.scope !== "shot") generation++;
      if (message.scope !== "map") shotGeneration++;
      return;
    }
    const active = engine;
    if (!active) throw Error("资料尚未准备好");
    if (message.type === "reset-damage") {
      shotGeneration++;
      self.postMessage({ type: "damage-state", damage: active.resetDamage() });
      return;
    }
    if (message.type === "inspect") {
      const started = performance.now();
      const first = active.inspect(message);
      self.postMessage({ type: "hit", inspection: true, id: message.id, revision: message.revision,
        shot: false, first, computeMs: performance.now() - started,
        analysis: { layers: [], status: "inspection" }, internals: [], verdicts: { path: "unknown" } });
      return;
    }
    if (message.type === "power") {
      self.postMessage({
        type: "power",
        id: message.id,
        ...active.ballistics({ ammoId: message.shell, distanceM: message.distance }),
      });
      return;
    }
    if (message.type === "hit") {
      const started = performance.now(),
        token = message.shot ? ++shotGeneration : shotGeneration;
      let computeMs = 0;
      const result = message.shot
        ? await (message.reconstruction && !message.previewOnly ? active.fire : active.simulate)(request(message, active), {
            cancelled: () => token !== shotGeneration || active !== engine,
            onProgress(event) {
              if (event.stage === "primary") computeMs = performance.now() - started;
              else
                self.postMessage({
                  type: "fragment-progress",
                  id: message.id,
                  revision: message.revision,
                  completed: event.completed,
                  total: event.total,
                });
            },
          })
        : active.evaluate(request(message, active));
      if (!result || active !== engine || (message.shot && token !== shotGeneration)) return;
      if (!message.shot || message.reconstruction) computeMs = performance.now() - started;
      self.postMessage({
        ...result,
        type: "hit",
        id: message.id,
        revision: message.revision,
        shot: message.shot,
        computeMs,
        fragments: result.fragments ?? result.experiments.fragmentGeometry?.result ?? null,
      });
      return;
    }
    if (message.type === "map") {
      const token = ++generation;
      for await (const chunk of active.sampleGrid(request(message, active), message, {
        cancelled: () => token !== generation || active !== engine,
      })) {
        if (token !== generation || active !== engine) return;
        const pixels = new Uint8ClampedArray(chunk.values.length * 4);
        chunk.values.forEach((code, i) => pixels.set(colors[code], i * 4));
        self.postMessage(
          {
            type: "map",
            revision: message.revision,
            y: chunk.row,
            count: chunk.rows,
            width: chunk.width,
            height: chunk.height,
            completed: chunk.completed,
            pixels,
          },
          [pixels.buffer],
        );
      }
      return;
    }
    throw Error("未知分析请求");
  } catch (error) {
    self.postMessage({
      type: "error",
      request: message.type,
      id: message.id,
      revision: message.revision,
      code: error.code ?? "ENGINE_FAILURE",
      message: error.message,
    });
  }
};
