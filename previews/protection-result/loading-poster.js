/* global __TARGET_IDS__, __DEFAULT_TARGET_ID__ */
// Built as a small, independent script so the portrait starts loading before the 3D bundle.
(() => {
  const ids = __TARGET_IDS__;
  const requested = new URLSearchParams(location.search).get("vehicle");
  const id = ids.includes(requested) ? requested : __DEFAULT_TARGET_ID__;
  const poster = document.querySelector("#poster");
  poster.addEventListener("load", () => {
    if (!document.querySelector("#model-loading").hidden) poster.hidden = false;
  }, { once: true });
  poster.src = `https://static.encyclopedia.warthunder.com/images/${id}.png`;
})();
