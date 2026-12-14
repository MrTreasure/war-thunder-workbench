import type { GaijinBattle } from "./gaijin-model";

type Rounds = ReturnType<
  typeof import("./recent-battles-model").readRecentBattleResponse
>["rounds"];
export type RecentBattleRead = { rounds?: Rounds; items: GaijinBattle[]; cacheExpiresAt?: string };

/** Private results use the server's expiry and one verified account/UID scope. */
export function createRecentBattlesCache(now = Date.now) {
  const rounds = new WeakMap<GaijinBattle[], Rounds>();
  let slot: {
    scope: string;
    value?: GaijinBattle[];
    expires: number;
    flight?: Promise<GaijinBattle[]>;
    details: Map<string, Promise<GaijinBattle>>;
  } | null = null;
  return {
    rounds: (items: GaijinBattle[]) => rounds.get(items) ?? [],
    detail(scope: string, id: string, read: () => Promise<GaijinBattle>) {
      if (!slot || slot.scope !== scope) slot = { scope, expires: 0, details: new Map() };
      const current = slot;
      const cached = current.details.get(id);
      if (cached) return cached;
      const flight = Promise.resolve()
        .then(read)
        .catch((error) => {
          if (current.details.get(id) === flight) current.details.delete(id);
          throw error;
        });
      current.details.set(id, flight);
      return flight;
    },
    load(scope: string, read: () => Promise<RecentBattleRead>, force = false) {
      if (!slot || slot.scope !== scope) slot = { scope, expires: 0, details: new Map() };
      const current = slot;
      if (current.flight) return current.flight;
      if (!force && current.value && current.expires > now()) return Promise.resolve(current.value);
      const flight = Promise.resolve()
        .then(read)
        .then((receipt) => {
          if (receipt.rounds) rounds.set(receipt.items, receipt.rounds);
          if (slot === current) {
            current.value = receipt.items;
            current.details.clear();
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
