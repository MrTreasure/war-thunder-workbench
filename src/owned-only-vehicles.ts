import type { CountryPayload, Tree, TreeNode, Vehicle } from "./models";

export type OwnedOnlyEntry = {
  country: string;
  category: string;
  unit: Pick<
    Vehicle,
    "id" | "name" | "nameEn" | "nameZhCN" | "nameRu" | "nameJa" | "rank" | "role" | "br" | "premium"
  >;
};

export function supplementalVehicle({ unit }: OwnedOnlyEntry): Vehicle {
  const encyclopedia = "https://static.encyclopedia.warthunder.com";
  return {
    ...unit,
    kind: unit.premium ? "premium" : "special",
    side: "special",
    req: null,
    price: null,
    store: null,
    market: null,
    imageUrl: `${encyclopedia}/images/${unit.id}.png`,
    thumbnailUrl: `${encyclopedia}/slots/${unit.id}.png`,
  };
}

const none: ReadonlySet<string> = new Set();
const ranks = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export function visibleCountryTrees(
  payload: CountryPayload,
  ownedIds: ReadonlySet<string> = none,
  showHidden = false,
): CountryPayload["trees"] {
  const entries = payload.ownedOnlyVehicles ?? [];
  if (!entries.length) return payload.trees;
  const hidden = new Set(entries.map(({ unit }) => unit.id.toLowerCase()));
  const owned = showHidden ? hidden : new Set([...ownedIds].map((id) => id.toLowerCase()));
  return Object.fromEntries(
    Object.entries(payload.trees).map(([category, tree]) => {
      const unlocked = entries.filter(
        (entry) => entry.category === category && owned.has(entry.unit.id.toLowerCase()),
      );
      if (!tree && !unlocked.length) return [category, null];
      return [category, visibleTree(tree, hidden, owned, unlocked)];
    }),
  );
}

function visibleTree(
  original: Tree | null,
  hidden: ReadonlySet<string>,
  owned: ReadonlySet<string>,
  unlocked: OwnedOnlyEntry[],
): Tree {
  const counts = { total: 0, research: 0, special: 0, groups: 0 };
  const nodeIds = new Set<string>();
  const unitIds = new Set<string>();
  const canonicalIds = new Set<string>();
  const filter = (nodes: TreeNode[], side: "research" | "special") =>
    nodes.flatMap((node) => {
      for (const unit of node.members) canonicalIds.add(unit.id.toLowerCase());
      const members = node.members.filter(
        (unit) => !hidden.has(unit.id.toLowerCase()) || owned.has(unit.id.toLowerCase()),
      );
      if (!members.length) return [];
      nodeIds.add(node.id);
      for (const unit of members) unitIds.add(unit.id);
      counts[side] += members.length;
      counts.total += members.length;
      if (node.group && members.length > 1) counts.groups++;
      return [{ ...node, members, group: node.group && members.length > 1 }];
    });
  const bands = (original?.ranks ?? []).map((rank) => ({
    ...rank,
    research: filter(rank.research, "research"),
    special: filter(rank.special, "special"),
  }));
  let specialColumns = original?.specialColumns ?? 0;
  for (const entry of unlocked) {
    if (canonicalIds.has(entry.unit.id.toLowerCase())) continue;
    const unit = supplementalVehicle(entry);
    let rank = bands.find((band) => band.rank === unit.rank);
    if (!rank) {
      rank = { rank: unit.rank, research: [], special: [], rows: 0 };
      bands.push(rank);
    }
    const row =
      Math.max(-1, ...rank.special.filter((node) => node.column === 0).map((node) => node.row)) + 1;
    rank.special.push({
      id: unit.id,
      name: unit.name,
      row,
      column: 0,
      req: null,
      group: false,
      variant: false,
      members: [unit],
    });
    specialColumns = Math.max(specialColumns, 1);
    counts.special++;
    counts.total++;
  }
  bands.sort((left, right) => ranks.indexOf(left.rank) - ranks.indexOf(right.rank));
  for (const rank of bands)
    rank.rows = Math.max(0, ...[...rank.research, ...rank.special].map((node) => node.row + 1));
  return {
    ranks: bands,
    columns: original?.columns ?? 0,
    specialColumns,
    counts,
    edges: (original?.edges ?? []).filter(
      (edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to) && unitIds.has(edge.sourceReq),
    ),
  };
}
