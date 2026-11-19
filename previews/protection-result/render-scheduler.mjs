export function createRenderScheduler(
  render,
  requestFrame = requestAnimationFrame,
  cancelFrame = cancelAnimationFrame,
) {
  let pending = null;
  function draw() {
    if (pending !== null) return;
    pending = requestFrame(() => {
      pending = null;
      render();
    });
  }
  function cancel() {
    if (pending !== null) cancelFrame(pending);
    pending = null;
  }
  return { draw, cancel };
}
