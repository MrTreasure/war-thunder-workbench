import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { build } from "esbuild";
import { parseHTML } from "linkedom";
import { readFile } from "node:fs/promises";

process.env.NODE_ENV = "development";
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { outputFiles } = await build({
  entryPoints: ["src/VehicleThumbnail.tsx", "src/VehicleImage.tsx"],
  outdir: "artifacts/vehicle-media-test",
  bundle: true,
  write: false,
  format: "cjs",
  jsx: "automatic",
  external: ["react", "react/jsx-runtime"],
});
const components = Object.assign(
  {},
  ...outputFiles.map(({ text }) => {
    const module = { exports: {} };
    new Function("require", "module", "exports", text)(
      createRequire(import.meta.url),
      module,
      module.exports,
    );
    return module.exports;
  }),
);
const settings = JSON.parse(
  await readFile(new URL("../data/catalog-settings.json", import.meta.url), "utf8"),
);

async function scenario(component, exercise) {
  const { window, document } = parseHTML("<html><body><main></main></body></html>");
  const previous = new Map();
  for (const [key, value] of Object.entries({ window, document, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root = createRoot(document.querySelector("main"));
  const render = (unit) =>
    act(async () => root.render(createElement(components[component], { unit })));
  const event = (type) =>
    act(async () => document.querySelector("img").dispatchEvent(new window.Event(type)));
  try {
    await exercise({ render, event, document });
  } finally {
    await act(async () => root.unmount());
    for (const [key, value] of previous) {
      if (value) Object.defineProperty(globalThis, key, value);
      else delete globalThis[key];
    }
  }
}
const unit = {
  id: "fixture",
  name: "Fixture",
  imageUrl: "https://example.test/large.png",
  thumbnailUrl: "https://example.test/slot.png",
};
test("card retries official art then construction art, stops on failure and resets on vehicle change", async () => {
  await scenario("VehicleThumbnail", async ({ render, event, document }) => {
    await render(unit);
    assert.equal(document.querySelector("img").src, unit.thumbnailUrl);
    await event("error");
    assert.equal(document.querySelector("img").src, unit.imageUrl);
    await event("error");
    assert.equal(document.querySelector("img").src, settings.vehicleImageFallback.thumbnailUrl);
    assert.equal(document.querySelector("img").alt, "官方图片施工中");
    await event("error");
    assert.equal(document.querySelector("img"), null);
    await render({ ...unit, id: "another" });
    assert.equal(document.querySelector("img").src, unit.thumbnailUrl);
  });
});
test("detail uses the official large placeholder and retries updated art for the same vehicle", async () => {
  await scenario("VehicleImage", async ({ render, event, document }) => {
    await render(unit);
    await event("error");
    assert.equal(document.querySelector("img").src, unit.thumbnailUrl);
    await event("error");
    assert.equal(document.querySelector("img").src, settings.vehicleImageFallback.imageUrl);
    await event("load");
    assert(document.querySelector("main").textContent.includes("官方图片施工中"));
    await render({ ...unit, imageUrl: "https://example.test/updated.png" });
    assert.equal(document.querySelector("img").src, "https://example.test/updated.png");
  });
});
test("identical source URLs are attempted once before the placeholder", async () => {
  await scenario("VehicleThumbnail", async ({ render, event, document }) => {
    await render({ ...unit, thumbnailUrl: unit.imageUrl });
    await event("error");
    assert.equal(document.querySelector("img").src, settings.vehicleImageFallback.thumbnailUrl);
  });
});
