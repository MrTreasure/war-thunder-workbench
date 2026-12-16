import type { Vehicle } from "./models";

export function goldenEagleQuote(
  unit: { price?: number | null; ge?: number | null; gePrice?: Vehicle["gePrice"] },
  now = Date.now(),
) {
  const proof = unit.gePrice;
  const sale =
    !!proof?.saleStartsAt &&
    !!proof.saleEndsAt &&
    Date.parse(proof.saleStartsAt) <= now &&
    now < Date.parse(proof.saleEndsAt);
  return {
    amount: sale ? proof.historicalSaleGe : (proof?.regularGe ?? unit.price ?? unit.ge ?? null),
    sale,
  };
}
