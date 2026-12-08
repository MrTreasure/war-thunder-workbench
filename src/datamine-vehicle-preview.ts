import type { Tree, Vehicle } from "./models";

export type DataminePreviewVehicle = {
  country: string;
  category: string;
  column: number;
  shopGroup: string | null;
  releaseDate: string | null;
  hiddenInGame: boolean;
  removedFromGame?: boolean;
  silverCost: number | null;
  unit: Vehicle;
};

/** Display additions travel inside the selected, verified country package. */
export function withDatamineVehicles(
  original: Tree | null,
  entries: DataminePreviewVehicle[] = [],
  category: string,
): Tree | null {
  const additions = entries.filter((entry) => entry.category === category && !entry.removedFromGame);
  if (!original || !additions.length) return original;
  const tree: Tree = {
    ...original,
    ranks: original.ranks.map((rank) => ({
      ...rank,
      research: rank.research.map((node) => ({ ...node, members: [...node.members] })),
      special: rank.special.map((node) => ({ ...node, members: [...node.members] })),
    })),
    edges: [...original.edges],
    counts: { ...original.counts },
  };
  const nodes = () => tree.ranks.flatMap((rank) => [...rank.research, ...rank.special]);
  const known = new Set(nodes().flatMap((node) => node.members.map((unit) => unit.id)));
  const order = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  for (const entry of additions) {
    if (known.has(entry.unit.id)) continue; // Published facts replace preview facts.
    const unit = {
      ...entry.unit,
      dataminePreview: {
        releaseDate: entry.releaseDate,
        hiddenInGame: entry.hiddenInGame,
        silverCost: entry.silverCost,
      },
    };
    const parent = nodes().find(
      (node) => node.id === unit.req || node.members.some((v) => v.id === unit.req),
    );
    // Missing prerequisites remain in provenance data, never invent a branch.
    unit.req = parent ? unit.req : null;
    let rank = tree.ranks.find((rank) => rank.rank === unit.rank);
    if (!rank) {
      rank = { rank: unit.rank, research: [], special: [], rows: 0 };
      tree.ranks.push(rank);
      tree.ranks.sort((a, b) => order.indexOf(a.rank) - order.indexOf(b.rank));
    }
    const column =
      unit.side === "research" ? entry.column : Math.max(0, entry.column - original.columns);
    if (unit.side === "research") tree.columns = Math.max(tree.columns, column + 1);
    else tree.specialColumns = Math.max(tree.specialColumns, column + 1);
    const group = entry.shopGroup && rank[unit.side].find((node) => node.id === entry.shopGroup);
    if (group) {
      group.members.push(unit);
      group.group = true;
    } else {
      const siblings = rank[unit.side].filter((node) => node.column === column);
      const row =
        parent && siblings.includes(parent)
          ? parent.row + 1
          : Math.max(-1, ...siblings.map((node) => node.row)) + 1;
      for (const sibling of siblings) if (sibling.row >= row) sibling.row++;
      rank[unit.side].push({
        id: unit.id,
        name: unit.name,
        group: false,
        variant: false,
        row,
        column,
        req: unit.req,
        members: [unit],
      });
      rank.rows = Math.max(rank.rows, ...rank[unit.side].map((node) => node.row + 1));
      if (parent && unit.side === "research")
        tree.edges.push({ from: parent.id, to: unit.id, sourceReq: unit.req! });
    }
    known.add(unit.id);
    tree.counts.total++;
    tree.counts[unit.side]++;
  }
  return tree;
}
