import { unzipSync } from "three/addons/libs/fflate.module.js";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ type: "phase", phase: "正在解压模型资源…" });
    const files = unzipSync(new Uint8Array(data));
    self.postMessage(
      { type: "complete", files },
      Object.values(files).map((f) => f.buffer),
    );
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
};
