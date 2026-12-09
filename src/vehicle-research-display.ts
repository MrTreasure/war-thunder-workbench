/** Display-only RP/price state from verified per-vehicle progress and real ownership. */
export function remainingResearchPoints(
  required: number | null | undefined,
  progress: number | null | undefined,
  owned = false,
) {
  if (owned) return 0;
  // A verified zero requirement is complete even without account progress.
  if (required === 0) return 0;
  if (
    required == null ||
    progress == null ||
    !Number.isSafeInteger(required) ||
    !Number.isSafeInteger(progress) ||
    required < 0 ||
    progress < 0
  )
    return undefined;
  return Math.max(0, required - progress);
}
export function personalVehicleResearchDisplay(
  unit: { rp?: number | null; wikiDetails?: { purchase?: { currency: string; amount: number } } },
  progress: number | null | undefined,
  owned: boolean | undefined,
) {
  if (owned) return {};
  const remainingRp = remainingResearchPoints(unit.rp, progress);
  const price = unit.wikiDetails?.purchase;
  const pendingPurchaseSl =
    remainingRp === 0 &&
    price?.currency === "SL" &&
    Number.isSafeInteger(price.amount) &&
    price.amount > 0
      ? price.amount
      : undefined;
  return { remainingRp, pendingPurchaseSl };
}

export function researchProgressPercent(
  required: number | null | undefined,
  progress: number | null | undefined,
) {
  if (remainingResearchPoints(required, progress) === undefined) return undefined;
  return required === 0 ? 100 : Math.floor((Math.min(progress!, required!) * 100) / required!);
}
