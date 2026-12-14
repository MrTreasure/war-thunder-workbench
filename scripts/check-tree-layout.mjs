import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/TreeCanvas.tsx"],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  jsx: "automatic",
  external: ["react", "react/jsx-runtime"],
  plugins: [
    {
      name: "geometry-only",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/VehicleTile$/ }, () => ({
          path: "tile",
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export function VehicleTile() { return null; }",
        }));
      },
    },
  ],
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports,
);
const { treeLayout, treeFolderGeometry: geometry } = module.exports;
const theme = JSON.parse(readFileSync("data/vehicle-card-theme.json", "utf8"));
const css = readFileSync("src/research-tree-game.css", "utf8");
// The actual out-of-card quote extent must fit inside the animated clipping envelope.
const quoteRule = css.match(/\.vehicle-card\.wt-game-card > \.wt-game-pack-price \{([^}]+)\}/)[1];
const quoteExtent = -Number(quoteRule.match(/bottom:\s*(-?[\d.]+)px/)[1]);
const cardHeight = theme.geometry.cardHeight;
assert(geometry.priceSpace >= quoteExtent);
const fixture = (count) => ({
  columns: 1,
  specialColumns: 1,
  edges: [],
  ranks: [
    {
      rank: "I",
      rows: 2,
      research: [],
      special: [
        {
          id: "pack-folder",
          row: 0,
          column: 0,
          group: true,
          members: Array.from({ length: count }, (_, index) => ({
            id: `pack-${index}`,
            side: "special",
            kind: "pack",
          })),
        },
        {
          id: "next-row",
          row: 1,
          column: 0,
          group: false,
          members: [{ id: "next-unit", side: "special", kind: "pack" }],
        },
      ],
    },
  ],
});
for (const count of [2, 3, 6]) {
  const tree = fixture(count);
  for (const open of [false, true]) {
    const layout = treeLayout(tree, new Set(open ? ["pack-folder"] : []));
    const folder = layout.positions.get("pack-folder"),
      next = layout.positions.get("next-row");
    const headerBottom = folder.y + cardHeight + quoteExtent + geometry.toggleHeight;
    const lastQuoteBottom = open
      ? folder.y +
        cardHeight +
        geometry.priceSpace +
        geometry.toggleHeight +
        geometry.topPadding +
        (count - 1) * cardHeight +
        (count - 2) * geometry.memberGap +
        quoteExtent
      : headerBottom;
    assert(
      folder.y + folder.height >= lastQuoteBottom,
      `${count} pack cards: last quote must stay in the folder footprint`,
    );
    assert(
      next.y > lastQuoteBottom,
      `${count} pack cards: the following row must not cover the quote`,
    );
    assert(
      layout.height > next.y + cardHeight + quoteExtent,
      "The canvas must contain the final standalone quote",
    );
  }
}
console.log(
  "Tree folder layout verified: 2/3/6 pack cards, collapsed/expanded quote bounds, following rows and canvas bounds.",
);
