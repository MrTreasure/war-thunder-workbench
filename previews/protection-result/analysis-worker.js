import { createProtectionEngine, ENGINE_SCHEMA, ENGINE_COORDINATES } from "./engine/index.mjs";
import { capabilityReasons } from "./protection-capabilities.mjs";
// Transport adapter only. Geometry, ballistics, grid sampling and experiments
// are implemented by the same DOM-free engine used in Node regression tests.
let engine,
  generation = 0,
  shotGeneration = 0,
  damageEpoch = 0;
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
self.onmessage = async ({ data: message }) => {
  try {
    if (message.type === "init") {
      generation++;
      shotGeneration++;
      engine = null;
      damageEpoch = 0;
      engine = createProtectionEngine(message.data, { datasetId: message.datasetId ?? null });
      self.postMessage({ type: "ready", engine: engine.capabilities, ammunition: engine.capabilities.ammunition ?? [], damageEpoch });
      return;
    }
    if (message.type === "cancel") {
      if (message.scope !== "shot") generation++;
      if (message.scope !== "map") shotGeneration++;
      self.postMessage({ type: "cancelled", scope: message.scope, revision: message.revision });
      return;
    }
    const active = engine;
    if (!active) throw Error("资料尚未准备好");
    if (message.type === "reset-damage") {
      shotGeneration++;
      const damage = active.resetDamage();
      damageEpoch = damage.epoch ?? damageEpoch + 1;
      self.postMessage({ type: "damage-state", damage, damageEpoch, resetId: message.resetId });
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
      if (message.shot && message.damageEpoch !== undefined && message.damageEpoch !== damageEpoch) {
        const error = Error("载具损伤状态已更新，请重新发射。");
        error.code = "STALE_DAMAGE_EPOCH";
        throw error;
      }
      const epoch = damageEpoch;
      const support = active.ammunitionSupport?.({ ammoId: message.shell });
      if (message.reconstruction && !message.previewOnly && support && !support.damage.supported) {
        const error = Error(`所选弹药仅支持路径分析，累计损伤不可用：${capabilityReasons(support.damage)}`);
        error.code = "UNSUPPORTED_DAMAGE";
        throw error;
      }
      const input = request(message, active);
      let fixedFrontal = false;
      if (!message.shot && message.fixedFrontal) {
        const picked = active.inspect(message);
        if (picked?.frontalOrigin) {
          input.ray = { origin: picked.frontalOrigin, direction: [-1, 0, 0] };
          fixedFrontal = true;
        }
      }
      const started = performance.now(),
        token = message.shot ? ++shotGeneration : shotGeneration;
      let computeMs = 0;
      const result = message.shot
        ? await (message.reconstruction && !message.previewOnly ? active.fire : active.simulate)(input, {
            cancelled: () => token !== shotGeneration || active !== engine || epoch !== damageEpoch,
            onProgress(event) {
              if (event.stage === "primary") computeMs = performance.now() - started;
              else if (token === shotGeneration && epoch === damageEpoch && active === engine)
                self.postMessage({
                  type: "fragment-progress",
                  stage: event.stage,
                  damageEpoch: epoch,
                  id: message.id,
                  revision: message.revision,
                  completed: event.completed,
                  total: event.total,
                });
            },
          })
        : active.evaluate(input);
      if (!result || active !== engine || (message.shot && token !== shotGeneration)) return;
      if (!message.shot || message.reconstruction) computeMs = performance.now() - started;
      self.postMessage({
        ...result,
        type: "hit",
        id: message.id,
        revision: message.revision,
        damageEpoch: result.damage?.epoch ?? epoch,
        simulationMode: message.reconstruction && !message.previewOnly ? "damage" : "path",
        shot: message.shot,
        fixedFrontal,
        computeMs,
        fragments: result.fragments ?? result.experiments?.fragmentGeometry?.result ?? null,
      });
      return;
    }
    if (message.type === "map") {
      const token = ++generation;
      for await (const chunk of active.sampleFrontalMap({ ammoId: message.shell, distanceM: message.distance, frame: message.frame, criterion: message.criterion }, {
        cancelled: () => token !== generation || active !== engine,
      })) {
        if (token !== generation || active !== engine) return;
        self.postMessage({ type: "map", revision: message.revision, ...chunk }, [chunk.texels.buffer, chunk.surfaceTexels.buffer, chunk.margins.buffer]);
      }
      return;
    }
    throw Error("未知分析请求");
  } catch (error) {
    self.postMessage({
      type: "error",
      request: message.type,
      resetId: message.resetId,
      id: message.id,
      revision: message.revision,
      damageEpoch,
      code: error.code ?? "ENGINE_FAILURE",
      message: error.message,
    });
  }
};
