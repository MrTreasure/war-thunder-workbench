import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { rewardValues } from "../src/datamine-reward-values.mjs";
import { validateDatamineRewards } from "./prepare-datamine-rewards.mjs";

const rank = { goldPlaneExpMul: 2 };
const wp = {
  rewardMulVisual: {
    premRewardMulVisualPart: 0.5,
    rewardMulVisualArcade: 1,
    rewardMulVisualHistorical: 1,
    rewardMulVisualSimulation: 1,
  },
};
const ordinary = {
  expMul: 2.44,
  rewardMulArcade: 1.52,
  rewardMulHistorical: 1.91,
  rewardMulSimulation: 2.06,
};
const normal = rewardValues(ordinary, rank, wp);
assert.equal(normal.rp.percent, 244);
assert.equal(rewardValues({ rewardMulArcade: 0.95 }, rank, wp).sl.ab.percent, 100);
assert.deepEqual(
  Object.values(normal.sl).map((row) => row.percent),
  [150, 190, 210],
);
for (const identity of [{ costGold: 9270 }, { premPackAir: true }]) {
  const premium = rewardValues(
    {
      ...identity,
      expMul: 2.32,
      rewardMulArcade: 3.04,
      rewardMulHistorical: 3.91,
      rewardMulSimulation: 4.91,
    },
    rank,
    wp,
  );
  assert.equal(premium.rp.percent, 464);
  assert.deepEqual(
    Object.values(premium.sl).map((row) => row.percent),
    [300, 390, 490],
  );
}
const zero = rewardValues({ expMul: 0, rewardMulArcade: 0 }, rank, wp);
assert.equal(zero.rp.percent, 0);
assert.equal(zero.sl.ab.percent, 0);
assert.equal(zero.sl.rb, null);
assert.equal(rewardValues({}, rank, wp).rp, null);
assert.equal(rewardValues(null, rank, wp).status, "not_present");
assert.throws(() =>
  rewardValues({ costGold: 1 }, rank, { rewardMulVisual: { premRewardMulVisualPart: 1 } }),
);
const data = JSON.parse(await readFile("data/datamine-rewards.json", "utf8"));
validateDatamineRewards(data);
assert.equal(data.vehicles.germ_pzkpfw_vi_ausf_h1_tiger.sourceId, "germ_pzkpfw_VI_ausf_h1_tiger");
assert.equal(data.vehicles.ussr_t_80ud.rp.percent, 464);
console.log(
  `Datamine rewards: ${Object.keys(data.vehicles).length} identities; ordinary/premium display rounding, pack identity, missing/zero separation and provenance passed.`,
);
