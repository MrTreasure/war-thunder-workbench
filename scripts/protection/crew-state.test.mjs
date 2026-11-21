import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accumulateCrewDamage, entersCrewDeathBranch } from "../../previews/protection-result/engine/crew-state.mjs";
const fixture = JSON.parse(readFileSync(new URL("./fixtures/native-crew-state.json", import.meta.url)));

test("crew accumulation matches 60 isolated native instruction cases", () => {
  for (const { expected, ...input } of fixture.accumulation)
    assert.deepEqual(accumulateCrewDamage(input), expected, JSON.stringify(input));
});

test("crew death branch matches 40 native cases including reserve credit and zero survivors", () => {
  for (const { expected, ...input } of fixture.gate)
    assert.equal(entersCrewDeathBranch(input), expected, JSON.stringify(input));
});

test("repeated damage carries the remainder and cannot lose the same member twice", () => {
  const initial = { total: 1, lost: 0, alive: 4, accumulated: 0, perMember: 40 };
  const first = accumulateCrewDamage({ ...initial, damage: 25 });
  assert.equal(first.loss, 0);
  const second = accumulateCrewDamage({ ...initial, ...first, damage: 20 });
  assert.deepEqual(second, { loss: 1, lost: 1, alive: 3, accumulated: 5 });
  const third = accumulateCrewDamage({ ...initial, ...second, damage: 100 });
  assert.equal(third.loss, 0);
  assert.equal(third.alive, 3);
});

test("missing state and invalid damage cannot produce a fabricated casualty", () => {
  assert.throws(() => accumulateCrewDamage({ total: 1, lost: 0, alive: 4, damage: 20 }));
  assert.throws(() => accumulateCrewDamage({ total: 1, lost: 0, alive: 4, damage: -1, accumulated: 0, perMember: 40 }));
  assert.throws(() => entersCrewDeathBranch({ alive: 1, minimum: 2 }));
});
