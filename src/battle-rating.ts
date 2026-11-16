/** Catalog BRs are integer steps from 1.0, not the displayed BR value. */
export function battleRating(step: number | null | undefined): number | null {
  return typeof step === "number" && Number.isSafeInteger(step) && step >= 0
    ? Number((step / 3 + 1).toFixed(1))
    : null;
}
