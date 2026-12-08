import html from "../docs/replay-sandbox-preview/index.html?raw";
import css from "../docs/replay-sandbox-preview/style.css?raw";
import layout from "../docs/replay-sandbox-preview/layout.css?raw";
import glass from "./replay-map-glass.css?raw";
import { translateReplaySurface } from "./replay-ui-language";

const shellStyles = css
  .replace(/^@font-face[^\n]*\n/gmu, "")
  .replace(":root{", "[data-replay-surface]{")
  .replace(
    "body{margin:0;min-width:0;min-height:100dvh;",
    "[data-replay-surface]{margin:0;min-width:0;",
  );
const shellLayout = layout.replace("html, body {", "[data-replay-surface] {");

export function createReplayMapShell(host: HTMLDivElement) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const doc = host.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = `${shellStyles}\n${shellLayout}\n${glass}`;
  const template = new DOMParser().parseFromString(html, "text/html");
  const surface = doc.createElement("div");
  surface.dataset.replaySurface = "";
  surface.append(...template.body.children);
  surface.querySelector("#decoder-source")?.remove();
  translateReplaySurface(surface);
  root.replaceChildren(style, surface);
  return root;
}
