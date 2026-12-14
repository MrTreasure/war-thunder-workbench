import type { StatsUser } from "./player-stats-api";
type AccountView = {
  status: string;
  user: (Omit<StatsUser, "applicationRole"> & { applicationRole?: string }) | null;
};

export type FeatureAudience = boolean | Readonly<{ percentage: number }>;
export type FeatureSwitches = Readonly<Record<string, FeatureAudience>>;

export function isRolloutPercentage(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

/** V2 rollouts are authoritative; malformed or missing V2 entries stay closed. */
export function parseFeatureSwitches(value: {
  schemaVersion?: unknown;
  flags?: Record<string, unknown>;
  rollouts?: Record<string, unknown>;
}): FeatureSwitches {
  const flags = value.flags || {};
  const rollouts = value.rollouts || {};
  return Object.fromEntries(
    [...new Set([...Object.keys(flags), ...Object.keys(rollouts)])]
      .filter((key) => /^[a-z][a-z0-9-]{0,63}$/.test(key))
      .map((key) => {
        const rollout = rollouts[key];
        if (value.schemaVersion === 2 || Object.hasOwn(rollouts, key)) {
          const percentage =
            rollout && typeof rollout === "object" && "percentage" in rollout
              ? rollout.percentage
              : undefined;
          return [key, { percentage: isRolloutPercentage(percentage) ? percentage : 0 }];
        }
        return [key, flags[key] === true];
      }),
  );
}

/** Shared audience policy; the server rechecks live identity for every private operation. */
export function canUseFeature(
  view: Pick<AccountView, "status" | "user">,
  audience: FeatureAudience = false,
) {
  const user = view.user;
  if (view.status !== "authenticated" || !user?.id || user.applicationRole === "blocked")
    return false;
  if (
    user.isSuperAdmin === true ||
    user.applicationRole === "tester" ||
    user.applicationRole === "admin"
  )
    return true;
  const percentage = typeof audience === "boolean" ? (audience ? 100 : 0) : audience?.percentage;
  if (!isRolloutPercentage(percentage) || percentage === 0) return false;
  if (percentage === 100) return true;
  const identities = user.linkedAccounts?.filter((entry) => entry.provider === "heybox");
  if (identities?.length !== 1) return false;
  const id = identities[0].providerUserId;
  return typeof id === "string" && /^\d+$/.test(id) && Number(id.slice(-2)) < percentage;
}
