export function isRegisteredMapPreview() {
  return (
    import.meta.env.VITE_WT_MAP_REGISTERED_PREVIEW === "1" &&
    typeof window !== "undefined" &&
    window.location.origin === "https://render.mrtreasure.cc" &&
    window.location.pathname === "/war-thunder-trees/" &&
    new URLSearchParams(window.location.search).get("mapLayers") === "1"
  );
}
