import test from "node:test";
import assert from "node:assert/strict";
import { modificationState, lockedResearchIds } from "../src/vehicle-state.ts";
import type { Tree } from "../src/models.ts";

test("a researched predecessor unlocks the branch but does not count as purchased for the next rank", () => {
  const node = (id: string, rank: string, req: string | null = null) => ({
    id,
    req,
    members: [{ id, rank, req, rp: 100, side: "research" }],
  });
  const tree = {
    ranks: [
      { rank: "I", research: [node("a", "I"), node("b", "I", "a")], special: [] },
      { rank: "II", research: [node("c", "II")], special: [] },
    ],
  } as unknown as Tree;
  const locked = (ids: string[], rp: number) =>
    lockedResearchIds(tree, { I: 1 }, new Set(ids), new Map([["a", rp]]), new Set(), new Set());
  assert.deepEqual(
    [...locked([], 60).entries()],
    [
      ["b", "prerequisite"],
      ["c", "rank"],
    ],
  );
  assert.deepEqual([...locked([], 100).keys()], ["c"]);
  assert.equal(locked(["a"], 100).size, 0);
});

test("unconfirmed parts stay unknown and partial work is distinct from completion", () => {
  assert.equal(modificationState(false, true, 100, undefined), "unknown");
  assert.equal(modificationState(false, true, 100, 12), "researching");
  assert.equal(modificationState(false, true, 100, 12, true), "complete");
  assert.equal(modificationState(true, true, null, undefined), "complete");
});
