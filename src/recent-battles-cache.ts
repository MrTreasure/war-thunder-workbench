import type { GaijinBattle } from "./gaijin-model";

export type RecentBattleRead = { items: GaijinBattle[]; cacheExpiresAt?: string };

/** Private results use the server's expiry and one verified account/UID scope. */
export function createRecentBattlesCache(now = Date.now) {
  let slot: {
    scope: string;
    value?: GaijinBattle[];
    expires: number;
    flight?: Promise<GaijinBattle[]>;
  } | null = null;
  return {
    load(scope: string, read: () => Promise<RecentBattleRead>, force = false) {
      if (!slot || slot.scope !== scope) slot = { scope, expires: 0 };
      const current = slot;
      if (current.flight) return current.flight;
      if (!force && current.value && current.expires > now()) return Promise.resolve(current.value);
      const flight = Promise.resolve()
        .then(read)
        .then((receipt) => {
          if (slot === current) {
            current.value = receipt.items;
            current.expires = Date.parse(receipt.cacheExpiresAt || "");
          }
          return receipt.items;
        })
        .finally(() => {
          if (current.flight === flight) current.flight = undefined;
        });
      current.flight = flight;
      return flight;
    },
  };
}

export const recentBattlesCache = createRecentBattlesCache();
