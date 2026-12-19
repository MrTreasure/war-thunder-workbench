import uiAssets from "../data/workbench-ui-assets.json";
import { TreeFolder } from "./TreeFolder";
import { Chevron } from "./components/Chevron";
import { treeEdgePath } from "./tree-edge-path";
import cardTheme from "../data/vehicle-card-theme.json";

import { useEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import type { Catalog, Mode, Tree, TreeNode, Vehicle } from "./models";

import { VehicleTile } from "./VehicleTile";
import { vehicleRelease } from "./vehicle-release";
import { matchesVehicleFilter, rating } from "./vehicle-labels";
export { modes, rating, rpText } from "./vehicle-labels";
const at = (left: number, top: number, width?: number, height?: number): CSSProperties => ({
  left,
  top: 0,
  transform: `translateY(${top}px)`,
  width,
  height,
  position: "absolute",
});
// Keep the animated folder's CSS footprint and the row/edge layout in agreement.
export const treeFolderGeometry = {
  toggleHeight: 25,
  researchTabExtent: 14,
  priceSpace: 26,
  topPadding: 18,
  bottomPadding: 12,
  memberGap: 30,
};
function nodeHeight(node: TreeNode, expanded: Set<string>) {
  const count = node.members.length - 1;
  if (!node.group) return 102;
  const { toggleHeight, priceSpace, topPadding, bottomPadding, memberGap } = treeFolderGeometry;
  const cardHeight = cardTheme.geometry.cardHeight;
  const regular = node.members[0].side === "research";
  const header =
    cardHeight + (regular ? treeFolderGeometry.researchTabExtent : priceSpace + toggleHeight);
  return (
    header +
    (expanded.has(node.id) && count
      ? topPadding +
        count * cardHeight +
        (count - 1) * memberGap +
        (regular ? 0 : priceSpace) +
        bottomPadding
      : 0)
  );
}
export function treeLayout(tree: Tree, expanded: Set<string>) {
  const cell = cardTheme.geometry.cellWidth,
    mainX = 68,
    mainWidth = tree.columns * cell + 4,
    specialX = mainX + mainWidth + 28,
    specialWidth = Math.max(1, tree.specialColumns) * cell + 4,
    width = specialX + specialWidth + 14;
  const positions = new Map<string, { x: number; y: number; height: number; rowBottom: number }>();
  let cursor = 50;
  const ranks = tree.ranks.map((rank) => {
    const start = cursor;
    const rowCount = Math.max(rank.rows, ...rank.special.map((node) => node.row + 1), 1);
    const heights = Array.from({ length: rowCount }, () => 102);
    for (const node of [...rank.research, ...rank.special])
      heights[node.row] = Math.max(heights[node.row], nodeHeight(node, expanded));
    const starts: number[] = [];
    let y = cursor + 32;
    for (const height of heights) {
      starts.push(y);
      y += height + 38;
    }
    for (const side of ["research", "special"] as const)
      for (const node of rank[side]) {
        const x = (side === "research" ? mainX : specialX) + 12 + node.column * cell;
        positions.set(node.id, {
          x,
          y: starts[node.row],
          height: nodeHeight(node, expanded),
          rowBottom: starts[node.row] + heights[node.row],
        });
      }
    cursor = y + 7;
    return { rank, start };
  });
  return { positions, ranks, width, height: cursor + 10, mainX, mainWidth, specialX, specialWidth };
}
function folderRating(node: TreeNode, mode: Mode) {
  const values = node.members.map((unit) => Number(rating(unit, mode)));
  if (!values.every(Number.isFinite)) return "—";
  const min = Math.min(...values),
    max = Math.max(...values);
  return min === max ? min.toFixed(1) : min.toFixed(1) + "-" + max.toFixed(1);
}
const arrowScale = 1.5;
export function TreeCanvas({
  tree,
  catalog,
  mode,
  selected,
  query,
  expanded,
  toggle,
  zoom,
  filter,
  onSelect,
  locate,
  ownedVehicleIds,
  lockedIds,
}: {
  tree: Tree;
  catalog: Catalog;
  mode: Mode;
  selected: string | null;
  query: string;
  expanded: Set<string>;
  toggle: (id: string) => void;
  zoom: number;
  filter: string;
  onSelect: (id: string) => void;
  locate: number;
  lockedIds?: ReadonlyMap<string, "rank" | "prerequisite">;
  ownedVehicleIds?: ReadonlySet<string>;
}) {
  const layout = useMemo(() => treeLayout(tree, expanded), [tree, expanded]);
  const refs = useRef(new Map<string, HTMLElement>());
  const nodes = tree.ranks.flatMap((rank) => [...rank.research, ...rank.special]);
  const owners = new Map(
    nodes.flatMap((node) => node.members.map((unit) => [unit.id, node.id] as const)),
  );
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const incoming = new Map(tree.edges.map((edge) => [edge.to, edge.from]));
  const route = new Set<string>();
  let id = selected ? owners.get(selected) : undefined;
  while (id && !route.has(id)) {
    route.add(id);
    id = incoming.get(id);
  }
  const normal = (value: string) =>
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  const needle = normal(query);
  const visible = (unit: Vehicle) => matchesVehicleFilter(unit, filter);
  useEffect(() => {
    if (locate && selected) {
      for (const node of tree.ranks.flatMap((rank) => [...rank.research, ...rank.special]))
        if (node.members.some((unit) => unit.id === selected))
          refs.current.get(node.id)?.scrollIntoView({ block: "center", inline: "center" });
    }
  }, [locate, selected, tree]);
  return (
    <div
      className="canvas-space"
      style={{ width: Math.ceil(layout.width * zoom), height: Math.ceil(layout.height * zoom) }}
    >
      <div
        className={`canvas ${selected ? "has-route" : ""}`}
        style={
          {
            width: layout.width,
            height: layout.height,
            transform: `scale(${zoom})`,
            "--wt-wire-width": cardTheme.researchArrows.bodyWidth * arrowScale,
            "--wt-folder-tab-extent": treeFolderGeometry.researchTabExtent + "px",
            "--wt-folder-toggle-height": `${treeFolderGeometry.toggleHeight}px`,
            "--wt-folder-price-space": `${treeFolderGeometry.priceSpace}px`,
            "--wt-folder-top-padding": `${treeFolderGeometry.topPadding}px`,
            "--wt-folder-bottom-padding": `${treeFolderGeometry.bottomPadding}px`,
            "--wt-folder-member-gap": `${treeFolderGeometry.memberGap}px`,
            "--wt-folder-pack-background": cardTheme.premium.background,
            "--wt-folder-pack-border": cardTheme.premium.border,
            "--wt-folder-pack-owned-background": cardTheme.premium.ownedBackground,
            "--wt-folder-pack-owned-border": cardTheme.premium.ownedBorder,
            "--wt-tree-owned-tab-icon": `url("${uiAssets.icons.slotCrew.url}")`,
            "--wt-game-owned-icon": `url("${cardTheme.icons.owned}")`,
          } as CSSProperties
        }
      >
        <div className="column-panel" style={at(layout.mainX, 12, layout.mainWidth)} />
        <div
          className="column-panel is-special"
          style={at(layout.specialX, 12, layout.specialWidth)}
        />
        <div className="panel-heading" style={at(layout.mainX + 13, 29, layout.mainWidth - 26)}>
          常规研发<small>原始列位置 · 沿箭头向下</small>
        </div>
        <div
          className="panel-heading is-special"
          style={at(layout.specialX + 13, 29, layout.specialWidth - 26)}
        >
          金币 / 礼包及特殊载具<small>独立获取</small>
        </div>
        {layout.ranks.map(({ rank, start }) => (
          <div key={rank.rank}>
            <div
              className="rank-band"
              style={at(layout.mainX + 1, start, layout.width - layout.mainX - 15)}
            />
            <div className="rank-label" style={at(10, start + 12)}>
              RANK<b>{rank.rank}</b>
            </div>
            <div className="rank-note" style={at(layout.mainX + 13, start + 13)}>
              {rank.research.reduce((sum, node) => sum + node.members.length, 0)} 辆 · 常规研发
            </div>
          </div>
        ))}
        <svg className="edges" width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            <filter id="wt-tree-locked-tint" colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="1 0 0 0 0  0 0.243137 0 0 0  0 0 0.247059 0 0  0 0 0 0.466667 0"
              />
            </filter>
            {["arrow", "arrow-active", "arrow-locked"].map((id) => (
              <marker
                key={id}
                id={id}
                viewBox={cardTheme.researchArrows.viewBox}
                refX="9.5"
                refY="9.5"
                markerWidth={19 * arrowScale}
                markerHeight={19 * arrowScale}
                markerUnits="userSpaceOnUse"
                orient="0"
              >
                <path d={cardTheme.researchArrows.path} />
              </marker>
            ))}
          </defs>
          {tree.edges.map((edge) => {
            const from = layout.positions.get(edge.from),
              to = layout.positions.get(edge.to);
            if (!from || !to) return null;
            const folder = !!nodeMap.get(edge.from)?.group && expanded.has(edge.from);
            const d = treeEdgePath(
              {
                ...from,
                height: folder ? from.height : cardTheme.geometry.cardHeight,
              },
              to,
              cardTheme.geometry.cardWidth,
              folder,
            );
            const locked = nodeMap.get(edge.to)?.members.every((unit) => lockedIds?.has(unit.id));
            const active = route.has(edge.from) && route.has(edge.to);
            return (
              <path
                key={`${edge.from}:${edge.to}`}
                d={d}
                style={{ d: `path("${d}")` } as CSSProperties}
                className={`edge ${locked ? "is-locked" : active ? "is-route" : ""}`}
                markerEnd={
                  locked ? "url(#arrow-locked)" : active ? "url(#arrow-active)" : "url(#arrow)"
                }
              />
            );
          })}
        </svg>
        {nodes.map((node) => {
          const p = layout.positions.get(node.id)!;
          const side = node.members[0].side;
          const regularFolder = node.group && side === "research";
          const collapsed = regularFolder && !expanded.has(node.id);
          const muted = Boolean(
            (query &&
              !node.members.some((unit) =>
                normal(unit.name + (unit.nameEn || "") + unit.id).includes(needle),
              ) &&
              !route.has(node.id)) ||
            (selected && !route.has(node.id)),
          );
          return (
            <article
              ref={(element) => {
                if (element) refs.current.set(node.id, element);
                else refs.current.delete(node.id);
              }}
              className={`node ${side === "special" ? "is-special" : ""} ${node.members.some((unit) => unit.premium) ? "is-premium" : ""} ${node.group ? "is-group" : ""} ${expanded.has(node.id) ? "is-open" : ""} ${muted ? "is-muted" : ""} ${route.has(node.id) ? "is-route" : ""} ${node.members.some((unit) => unit.id === selected) ? "is-selected" : ""}`}
              key={node.id}
              data-research-folder={regularFolder || undefined}
              style={at(p.x, p.y)}
              hidden={side === "special" && !node.members.some(visible)}
            >
              <VehicleTile
                showResearchProgress
                unit={node.members[0]}
                folderName={collapsed ? node.name : undefined}
                modeRating={collapsed ? folderRating(node, mode) : undefined}
                newVehicle={node.members.some((unit) => vehicleRelease(unit).isNew)}
                shopCard
                folder={node.group && !expanded.has(node.id) ? node.members : undefined}
                researchLocked={lockedIds?.get(node.members[0].id)}
                owned={ownedVehicleIds?.has(node.members[0].id)}
                {...{ catalog, mode }}
                selected={node.members[0].id === selected}
                onSelect={() => onSelect(node.members[0].id)}
              />
              {node.group && (
                <>
                  <button
                    className="folder-toggle"
                    aria-label={`${expanded.has(node.id) ? "收起" : "展开"}${node.name} · ${node.members.length} 辆`}
                    aria-expanded={expanded.has(node.id)}
                    onClick={() => toggle(node.id)}
                  >
                    {regularFolder ? (
                      <span className="wt-folder-grip" aria-hidden="true" />
                    ) : (
                      <>
                        <span>
                          {node.variant ? "联动系统" : "折叠组"} · {node.members.length} 辆
                        </span>
                        <Chevron />
                      </>
                    )}
                  </button>
                  <TreeFolder open={expanded.has(node.id)}>
                    <div className="folder-members">
                      {node.members.slice(1).map((unit) => (
                        <div className="folder-member" key={unit.id}>
                          {unit.req &&
                            node.members.some((previous) => previous.id === unit.req) && (
                              <span className="folder-link" />
                            )}
                          <VehicleTile
                            showResearchProgress
                            {...{ unit, catalog, mode }}
                            shopCard
                            researchLocked={lockedIds?.get(unit.id)}
                            owned={ownedVehicleIds?.has(unit.id)}
                            selected={unit.id === selected}
                            onSelect={() => onSelect(unit.id)}
                          />
                        </div>
                      ))}
                    </div>
                  </TreeFolder>
                </>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
