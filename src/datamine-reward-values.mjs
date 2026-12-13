const modes = { ab: "Arcade", rb: "Historical", sb: "Simulation" };
const number = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
// Quirrel's tofloat/division use single precision; e.g. 0.95 / 0.1 must
// reach the native 9.5 tie instead of JavaScript's 9.499999999999998.
const roundBy = (value, step) =>
  Math.floor(Math.fround(Math.fround(value) / Math.fround(step)) + 0.5) * step;

/** Matches Unit.getWpRewardMulList and unitinfotype's public card export.
 * No account premium, purchased talisman, boosters or battle result is assumed. */
export function rewardValues(cost, rank, warpoints) {
  if (!cost) return { status: "not_present", premium: null, rp: null, sl: null };
  const premium =
    (number(cost.costGold) && Math.trunc(cost.costGold) > 0) || cost.premPackAir === true;
  const part = premium ? warpoints.rewardMulVisual?.premRewardMulVisualPart : 0;
  if (!number(part) || part >= 1) throw Error("Invalid premium display share");
  const rpFactor = premium ? rank.goldPlaneExpMul : 1;
  if (!number(rpFactor) || rpFactor <= 0) throw Error("Invalid premium RP factor");
  const rp = number(cost.expMul)
    ? {
        raw: cost.expMul,
        factor: rpFactor,
        percent: Math.floor(cost.expMul * rpFactor * 100 + 0.5),
      }
    : null;
  const sl = Object.fromEntries(
    Object.entries(modes).map(([mode, suffix]) => {
      const raw = cost[`rewardMul${suffix}`];
      const visual = warpoints.rewardMulVisual?.[`rewardMulVisual${suffix}`];
      if (!number(raw) || !number(visual)) return [mode, null];
      const base = roundBy(raw * visual * (1 - part), premium ? 0.05 : 0.1);
      const factor = roundBy(1 / (1 - part), 0.1);
      return [
        mode,
        {
          raw,
          visual,
          base: Number(base.toFixed(8)),
          factor: Number(factor.toFixed(8)),
          percent: Math.floor(base * factor * 100 + 0.5),
        },
      ];
    }),
  );
  return { status: "available", premium, rp, sl };
}
