export interface DatamineRewardValues {
  status: "available" | "not_present" | "not_collected";
  premium: boolean | null;
  rp: { raw: number; factor: number; percent: number } | null;
  sl: Partial<
    Record<
      "ab" | "rb" | "sb",
      {
        raw: number;
        visual: number;
        base: number;
        factor: number;
        percent: number;
      } | null
    >
  > | null;
}
export interface DatamineRewards extends DatamineRewardValues {
  version: string;
  commit: string;
  checkedAt: string;
  source: string;
  sources?: { path: string; commit: string; bytes: number; sha256: string; checkedAt: string }[];
}
export function rewardValues(
  cost: unknown,
  rank: unknown,
  warpoints: unknown,
): DatamineRewardValues;
