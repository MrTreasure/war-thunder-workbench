import { compileCollision, traceContacts } from "./geometry.mjs";
import { previewFragments } from "./fragment-preview.mjs";
import { analyzeKineticPath } from "./shot.mjs";
import { visualVerdict, intersectedInternals } from "./presentation.mjs";
let data,
  nodes,
  generation = 0,
  shotGeneration = 0;
const pause = () => new Promise((resolve) => setTimeout(resolve, 12));
function calculate(message, direction) {
  const shell = data.shells.find((s) => s.id === message.shell);
  if (
    !shell ||
    !Number.isFinite(message.distance) ||
    message.distance < 10 ||
    message.distance > 2000
  )
    throw Error("无效的分析条件");
  return analyzeKineticPath({
    nodes,
    parts: data.parts,
    shell,
    rules: data.rules,
    distance: message.distance,
    origin: message.origin,
    direction,
  });
}
self.onmessage = async ({ data: message }) => {
  try {
    if (message.type === "init") {
      data = message.data;
      nodes = compileCollision(data.collision.nodes);
      self.postMessage({ type: "ready" });
      return;
    }
    if (message.type === "cancel") {
      generation++;
      shotGeneration++;
      return;
    }
    if (!nodes) throw Error("资料尚未准备好");
    if (message.type === "hit") {
      const start = performance.now();
      const analysis = calculate(message, message.direction);
      const first =
        analysis.layers[0]?.contact ??
        traceContacts(nodes, message.origin, message.direction).find(
          (hit) => hit.facing === "front" && data.parts[hit.node],
        );
      const computeMs = performance.now() - start;
      let fragments = null;
      if (message.shot) {
        const token = ++shotGeneration;
        if (message.fragments) fragments = await previewFragments({
          analysis, shell: data.shells.find((s) => s.id === message.shell),
          nodes, parts: data.parts, direction: message.direction,
          sourceIndex: message.fragmentSourceIndex ?? null,
          cancelled: () => token !== shotGeneration, pause,
          progress: (completed, total) => self.postMessage({ type: "fragment-progress", id: message.id, revision: message.revision, completed, total }),
        });
        if (token !== shotGeneration) return;
      }
      self.postMessage({
        type: "hit",
        fragments,
        computeMs,
        id: message.id,
        revision: message.revision,
        shot: message.shot,
        analysis,
        first,
        internals: intersectedInternals(analysis, data.parts),
      });
    } else if (message.type === "map") {
      const token = ++generation,
        { width, height } = message;
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width * height > 20000
      )
        throw Error("无效的采样网格");
      let sliceStart = performance.now();
      for (let y = 0; y < height; y += 2) {
        if (token !== generation) return;
        const count = Math.min(2, height - y),
          pixels = new Uint8ClampedArray(width * count * 4);
        for (let row = 0; row < count; row++)
          for (let x = 0; x < width; x++) {
            const direction = message.corner.map(
              (v, i) =>
                v +
                (message.dx[i] * (x + 0.5)) / width +
                (message.dy[i] * (y + row + 0.5)) / height,
            );
            const result = calculate(message, direction),
              verdict = visualVerdict(result, message.criterion);
            const color =
              verdict === "penetrated"
                ? [65, 255, 24, 155]
                : verdict === "stopped"
                  ? [255, 59, 40, 145]
                  : verdict === "unknown"
                    ? [169, 185, 200, 125]
                    : [0, 0, 0, 0];
            pixels.set(color, (row * width + x) * 4);
            if (performance.now() - sliceStart > 8) {
              await pause();
              if (token !== generation) return;
              sliceStart = performance.now();
            }
          }
        if (token !== generation) return;
        self.postMessage(
          {
            type: "map",
            revision: message.revision,
            y,
            count,
            width,
            height,
            pixels,
            completed: y + count,
          },
          [pixels.buffer],
        );
        await pause();
      }
    }
  } catch (error) {
    self.postMessage({
      type: "error",
      request: message.type,
      id: message.id,
      revision: message.revision,
      message: error.message,
    });
  }
};
