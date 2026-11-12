export function requiredRankRows(rank) {
  let rows = 0;
  for (const node of [...rank.research, ...rank.special]) {
    if (!Number.isSafeInteger(node.row) || node.row < 0)
      throw Error(`Invalid node row: ${rank.rank}/${node.id}`);
    rows = Math.max(rows, node.row + 1);
  }
  return rows;
}

export function validateTreeRows(tree, context = "tree") {
  for (const rank of tree?.ranks || []) {
    const required = requiredRankRows(rank);
    if (!Number.isSafeInteger(rank.rows) || rank.rows < required || rank.rows < 0)
      throw Error(`Rank rows overflow: ${context}/${rank.rank}, registered=${rank.rows}, required=${required}`);
  }
}

export function expandRankRows(rank) {
  if (!Number.isSafeInteger(rank.rows) || rank.rows < 0) throw Error("Invalid registered row count");
  rank.rows = Math.max(rank.rows, requiredRankRows(rank));
  return rank;
}
