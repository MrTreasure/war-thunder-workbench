/** Client getUnitReqExp defaults an omitted field to zero, not a missing unit. */
export function datamineResearchCost(cost) {
  if (!cost || typeof cost !== "object" || Array.isArray(cost)) return null;
  if (!Object.hasOwn(cost, "reqExp")) return 0;
  return Number.isSafeInteger(cost.reqExp) && cost.reqExp >= 0 ? cost.reqExp : null;
}
