import type { Tree } from "./models";
import { indexTree } from "./planner.ts";

export function modificationState(
  complete: boolean,
  owned: boolean | undefined,
  required: number | null,
  spent: number | undefined,
  unlocked?: boolean,
) {
  if (
    complete ||
    unlocked ||
    required === 0 ||
    (required != null && spent != null && spent >= required)
  )
    return "complete";
  if (spent != null && spent > 0) return "researching";
  if (spent === 0 || owned === false || unlocked === false) return "unresearched";
  return "unknown";
}

// Evaluate gates against the unfiltered tree, not the current search or open folders.
export function lockedResearchIds(
  tree: Tree | null,
  gates: Record<string, number> | undefined,
  owned: ReadonlySet<string>,
  progress: ReadonlyMap<string, number>,
  current: ReadonlySet<string> | undefined,
  available: ReadonlySet<string>,
) {
  const locked = new Map<string, "rank" | "prerequisite">();
  if (!tree || !current) return locked;
  const { units, parents, aliases } = indexTree(tree);
  const purchased = new Set([...owned].map((id) => aliases.get(id) ?? id));
  const researched = new Set(purchased);
  const totals = new Map<string, number>();
  for (const id of purchased) {
    const unit = units.get(id);
    if (unit) totals.set(unit.rank, (totals.get(unit.rank) ?? 0) + 1);
  }
  for (const [id, rp] of progress) {
    const key = aliases.get(id) ?? id;
    const required = units.get(key)?.rp;
    if (required != null && rp >= required) researched.add(key);
  }
  // Existing regular research takes precedence over inferred lower-rank gates.
  const highestOpen = tree.ranks.reduce(
    (last, rank, i) =>
      rank.research.some((node) =>
        node.members.some(
          (unit) =>
            purchased.has(aliases.get(unit.id) ?? unit.id) ||
            current.has(unit.id) ||
            available.has(unit.id) ||
            progress.has(unit.id),
        ),
      )
        ? i
        : last,
    0,
  );
  let rankLocked = false;
  for (const [i, rank] of tree.ranks.entries()) {
    for (const node of rank.research) {
      for (const unit of node.members) {
        const id = aliases.get(unit.id) ?? unit.id;
        const parent = parents.get(id);
        if (
          researched.has(id) ||
          current.has(unit.id) ||
          available.has(unit.id) ||
          progress.has(unit.id) ||
          unit.rp === 0
        )
          continue;
        if (rankLocked || (parent && units.has(parent) && !researched.has(parent)))
          locked.set(unit.id, rankLocked ? "rank" : "prerequisite");
      }
    }
    if (i >= highestOpen && (totals.get(rank.rank) ?? 0) < (gates?.[rank.rank] ?? 0))
      rankLocked = true;
  }
  return locked;
}
