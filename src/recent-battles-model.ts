import { readBattleDetails } from "./battle-details-model.ts";
import type { GaijinBattle } from "./gaijin-model";

const unitPattern = /^[a-z0-9][a-z0-9_-]{0,127}$/;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const amount = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Validate private responses before rendering; never expose raw payloads or IDs as names. */
export function readRecentBattleResponse(value: unknown, expectedUid?: string) {
  const response = record(value);
  const uid = response.uid;
  if (typeof uid !== "string" || !/^\d{1,20}$/.test(uid) || (expectedUid && uid !== expectedUid))
    throw Error("对局账号已变化，请重新读取");
  const items = readRecentBattles(value, uid);
  const byId = new Map(items.map((item) => [item.id, item]));
  if (!Array.isArray(response.rounds)) throw Error("对局数据读取失败，请重试");
  const rounds = response.rounds.map(
    (round: {
      ids: string[];
      id: string;
      start: number;
      end: number;
      wins: number;
      losses: number;
      battles: number;
      researchPoints: number | null;
      silverLions: number | null;
      rpPerHour: number | null;
    }) => ({ ...round, items: round.ids.flatMap((id) => byId.get(id) ?? []) }),
  );
  return {
    uid,
    items,
    rounds,
    cacheExpiresAt:
      typeof response.cacheExpiresAt === "string" ? response.cacheExpiresAt : undefined,
  };
}

export function readRecentBattles(value: unknown, uid: string): GaijinBattle[] {
  const response = record(value);
  if (response.uid !== uid || !Array.isArray(response.items))
    throw Error("对局数据读取失败，请重试");
  return response.items
    .flatMap((input, index) => {
      const row = record(input),
        time = amount(row.time);
      if (time === null || time > 8640000000000) return [];
      const research = (Array.isArray(row.research) ? row.research : []).flatMap((input) => {
        const allocation = record(input);
        if (
          typeof allocation.id !== "string" ||
          !unitPattern.test(allocation.id) ||
          (allocation.kind !== "vehicle" && allocation.kind !== "modification")
        )
          return [];
        return [
          {
            id: allocation.id,
            kind: allocation.kind as "vehicle" | "modification",
            modificationId:
              allocation.kind === "modification" &&
              typeof allocation.modificationId === "string" &&
              unitPattern.test(allocation.modificationId)
                ? allocation.modificationId
                : null,
            rp: amount(allocation.rp),
          },
        ];
      });
      return [
        {
          id: typeof row.id === "string" && row.id ? row.id : `${time}:${index}`,
          time,
          mission: typeof row.mission === "string" ? row.mission : "",
          locName: typeof row.locName === "string" ? row.locName : "",
          country: typeof row.country === "string" ? row.country : "",
          mode: typeof row.mode === "string" ? row.mode : "",
          win: typeof row.win === "boolean" ? row.win : null,
          premiumApplied: row.premiumApplied === true,
          earlyLeave: row.earlyLeave === true,
          seconds:
            typeof row.seconds === "number" && Number.isFinite(row.seconds) && row.seconds >= 0
              ? row.seconds
              : null,
          score:
            typeof row.score === "number" && Number.isFinite(row.score) && row.score >= 0
              ? row.score
              : null,
          silverLions: amount(row.silverLions),
          researchPoints: amount(row.researchPoints),
          ammunitionCost: amount(row.ammunitionCost),
          respawnCost: amount(row.respawnCost),
          boosters: (Array.isArray(row.boosters) ? row.boosters : [])
            .slice(0, 64)
            .filter(
              (id): id is string =>
                typeof id === "string" && id.startsWith("booster_") && unitPattern.test(id),
            ),
          playedVehicles: [
            ...new Set(
              (Array.isArray(row.playedVehicles) ? row.playedVehicles : []).filter(
                (id): id is string => typeof id === "string" && unitPattern.test(id),
              ),
            ),
          ],
          research,
          details: readBattleDetails(row.details),
          ...(Object.hasOwn(row, "assists") ? { assists: amount(row.assists) } : {}),
          ...(Object.hasOwn(row, "captures") ? { captures: amount(row.captures) } : {}),
          vehicleCombat: (Array.isArray(row.vehicleCombat) ? row.vehicleCombat : []).flatMap(
            (input) => {
              const unit = record(input);
              return typeof unit.id === "string" && unitPattern.test(unit.id)
                ? [
                    {
                      id: unit.id,
                      kills: amount(unit.kills),
                      criticalHits: amount(unit.criticalHits),
                      deaths: amount(unit.deaths),
                      ...(unit.deathsEstimated === true ? { deathsEstimated: true } : {}),
                    },
                  ]
                : [];
            },
          ),
        },
      ];
    })
    .sort((a, b) => b.time - a.time);
}

export function battleCombatTotals(battle: GaijinBattle): readonly (number | null)[] {
  const vehicles = battle.vehicleCombat || [];
  const total = (field: "kills" | "deaths") =>
    vehicles.length && vehicles.every((row) => row[field] !== null)
      ? vehicles.reduce((sum, row) => sum + row[field]!, 0)
      : null;
  return [
    total("kills"),
    total("deaths"),
    battle.assists !== undefined
      ? battle.assists
      : battle.details
        ? battle.details.events.filter((event) => event.kind === "assist").length
        : null,
    battle.captures !== undefined
      ? battle.captures
      : battle.details
        ? battle.details.events.filter((event) => event.kind === "capture").length
        : null,
  ];
}

export function battleResearchTotal(battle: GaijinBattle, kind: "vehicle" | "modification") {
  const rows = battle.research.filter((row) => row.kind === kind);
  return rows.length && rows.every((row) => row.rp !== null)
    ? rows.reduce((sum, row) => sum + row.rp!, 0)
    : null;
}

export function groupRecentBattles(records: GaijinBattle[]) {
  const groups: GaijinBattle[][] = [];
  for (const battle of [...records].sort((a, b) => a.time - b.time)) {
    const group = groups.at(-1);
    if (!group || battle.time - group.at(-1)!.time >= 2 * 3600) groups.push([battle]);
    else group.push(battle);
  }
  return groups
    .map((items) => {
      const researchPoints = items.every((row) => row.researchPoints !== null)
        ? items.reduce((sum, row) => sum + row.researchPoints!, 0)
        : null;
      const seconds = items.every((row) => row.seconds !== null && row.seconds > 0)
        ? items.reduce((sum, row) => sum + row.seconds!, 0)
        : null;
      const silverLions = items.every((row) => row.silverLions !== null)
        ? items.reduce((sum, row) => sum + row.silverLions!, 0)
        : null;
      return {
        id: items[0].id,
        start: items[0].time,
        end: items.at(-1)!.time,
        researchPoints,
        silverLions,
        seconds,
        rpPerHour:
          researchPoints !== null && seconds !== null && seconds > 0
            ? Math.round((researchPoints * 3600) / seconds)
            : null,
        items: [...items].reverse(),
      };
    })
    .reverse();
}

export function readRecentBattleDetail(value: unknown, uid: string, id: string): GaijinBattle {
  const rows = readRecentBattles(value, uid);
  if (rows.length !== 1 || rows[0].id !== id) throw Error("对局数据读取失败，请重试");
  return rows[0];
}
