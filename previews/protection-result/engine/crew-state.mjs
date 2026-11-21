const float = Math.fround;
const thresholdEpsilon = float(4e-19);

function integer(value, name, maximum = 65535) {
  if (!Number.isInteger(value) || value < 0 || value > maximum)
    throw new RangeError(`Invalid ${name}`);
  return value;
}

function nonnegative(value, name) {
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(float(value)))
    throw new RangeError(`Invalid ${name}`);
  return float(value);
}

export function accumulateCrewDamage({ total, lost, alive, damage, accumulated, perMember }) {
  integer(total, "total");
  integer(lost, "lost", total);
  integer(alive, "alive");
  const threshold = nonnegative(perMember, "per-member threshold");
  const combined = float(nonnegative(damage, "damage") + nonnegative(accumulated, "accumulated"));
  if (!Number.isFinite(combined)) throw new RangeError("Accumulated damage overflow");
  const quotient = threshold > thresholdEpsilon ? float(combined / threshold) : 0;
  if (!Number.isFinite(quotient) || quotient >= 2147483648)
    throw new RangeError("Crew loss outside supported native integer range");
  const loss = Math.min(total - lost, Math.floor(quotient));
  return {
    loss,
    lost: lost + loss,
    alive: Math.max(0, alive - loss),
    accumulated: float(combined - float(float(loss) * threshold)),
  };
}

export function entersCrewDeathBranch({ alive, minimum, reserveCredit }) {
  integer(alive, "alive");
  integer(minimum, "minimum");
  integer(reserveCredit, "reserve credit", 1);
  return alive === 0 || alive + reserveCredit < minimum;
}
