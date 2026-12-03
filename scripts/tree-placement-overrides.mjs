import { expandRankRows } from "./tree-row-layout.mjs";

export function applyTreePlacementOverrides(trees, moves) {
  for (const { category, country, rank, folder, vehicles } of moves) {
    const tree = trees[category]?.[country];
    const targetRank = tree?.ranks.find((entry) => entry.rank === rank);
    const node = targetRank?.research.find((entry) => entry.id === folder && entry.group);
    if (!node || node.variant || tree.specialColumns < 1)
      throw Error(`Cannot apply tree placement override: ${category}/${country}/${rank}/${folder}`);
    const moving = new Set(vehicles);
    const retained = node.members.filter((unit) => !moving.has(unit.id));
    if (!retained.length || retained[0] !== node.members[0])
      throw Error(`Tree placement override would change the research folder: ${folder}`);
    const columns = tree.specialColumns;
    const occupied = new Set(targetRank.special.map((entry) => entry.row * columns + entry.column));
    let position = 0;
    for (const id of moving) {
      const unit = node.members.find((member) => member.id === id);
      if (
        !unit ||
        unit.req ||
        tree.ranks.some((entry) =>
          entry.research.some(
            (candidate) =>
              candidate.req === id || candidate.members.some((member) => member.req === id),
          ),
        )
      )
        throw Error(`Tree placement override conflicts with research prerequisites: ${id}`);
      while (occupied.has(position)) position++;
      targetRank.special.push({
        id,
        name: unit.name,
        group: false,
        variant: false,
        row: Math.floor(position / columns),
        column: position % columns,
        req: null,
        members: [{ ...unit, side: "special" }],
      });
      position++;
    }
    node.members = retained;
    if (retained.length === 1) {
      node.group = false;
      node.name = retained[0].name;
      tree.counts.groups--;
    }
    tree.counts.research -= moving.size;
    tree.counts.special += moving.size;
    expandRankRows(targetRank);
  }
}
