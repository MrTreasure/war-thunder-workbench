import legacyCountries from "../data/silver-crate-legacy-countries.json" with { type: "json" };
import boosterAssets from "../data/battle-booster-assets.json" with { type: "json" };

const gameSkin =
  "https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/ec34510b0e7494101adaef1f71bf30cc5e0bebb1/atlases.vromfs.bin_u/gameuiskin";

export const gameSkinImage = (file: string) => `${gameSkin}/${file}`;
export const silverCratePoolPath = "silver-crate/pool";

export interface SilverCratePrize {
  name: string;
  art?: string;
  image?: string;
  imageKind?: "prize" | "category";
  overlay?: string;
  variant: "vehicle" | "booster" | "spare" | "wager" | "order" | "coins" | "bars" | "collectible";
  number?: string;
  vehicle?: string;
  country?: string;
}

export const silverCrateDemoPrizes = {
  research: {
    name: "研发点加成",
    art: "items_booster_shape1.png",
    overlay: "items_booster_rp.png",
    variant: "booster",
    number: "+30%",
  },
  income: {
    name: "银狮加成",
    art: "items_booster_shape1.png",
    overlay: "items_booster_wp.png",
    variant: "booster",
    number: "+50%",
  },
  spare: {
    name: "通用备用载具",
    art: "item_uni_spare.png",
    overlay: "uni_spare_star.png",
    variant: "spare",
  },
  wager: {
    name: "多重击杀赌券",
    art: "wager_background.png",
    overlay: "wager_kills.svg",
    variant: "wager",
  },
  order: {
    name: "通用杀手命令",
    art: "items_orders_bg.png",
    overlay: "items_orders_universal.png",
    variant: "order",
  },
  coins: { name: "10,000 银狮", art: "wp_coin.png", variant: "coins" },
  bars: { name: "1,000,000 银狮", art: "wp_coin.png", variant: "bars" },
  is7: { name: "IS-7", art: "blueprint_items_tank.png", variant: "vehicle", vehicle: "ussr_is_7" },
  f14: {
    name: "F-14A（伊朗）",
    art: "blueprint_items_aircraft.png",
    variant: "vehicle",
    vehicle: "f_14a_iriaf",
  },
  renown: {
    name: "声望号",
    art: "blueprint_items_ship.png",
    variant: "vehicle",
    vehicle: "uk_battlecruiser_renown",
  },
} as const satisfies Record<string, SilverCratePrize>;

// The pool awards a random booster category. Resolve its simulated tier once,
// using personal items only; the pool weights still select the category.
function personalRates(kind: "rp" | "wp") {
  const rates = Object.entries(boosterAssets.boosters)
    .filter(
      ([id, item]) =>
        item.personal &&
        id.startsWith("booster_" + kind + "_") &&
        /^booster_[a-z]+_\d+_\d+mp$/.test(id),
    )
    .map(([, item]) => (kind === "rp" ? item.rpPercent : item.slPercent))
    .filter((rate) => rate > 0 && rate <= 500);
  return [...new Set(rates)].sort((a, b) => a - b);
}
const ratesByImage: Record<string, number[]> = {
  "items_booster_rp.png": personalRates("rp"),
  "items_booster_wp.png": personalRates("wp"),
};

function boosterRates(prize: SilverCratePrize) {
  if (prize.variant !== "booster") return;
  return ratesByImage[prize.image?.split("/").pop() ?? ""];
}

function resolveBooster(prize: SilverCratePrize, random: () => number) {
  const rates = boosterRates(prize);
  if (!rates?.length || prize.number) return prize;
  return { ...prize, number: `+${rates[Math.floor(random() * rates.length)]}%` };
}

const reelLength = 45;
const targetSlot = reelLength - 3;
const stopOffsets = [0.5, -0.5, 0.34, -0.42];

const maximumRecords = 100;
export const silverCrateVisibleRecords = 10;
export const silverCrateLedgerKey = "wt-silver-crate-simulation-v1";
export const silverCratePoolCacheKey = "wt-silver-crate-last-pool-v1";
const totalWeight = 1_000_000;
const maximumPrizes = 1500;
const identifier = /^[a-zA-Z0-9_-]{1,64}$/;
const artworkURL =
  /^https:\/\/assets\.mrtreasure\.cc\/war-thunder\/(?:[A-Za-z0-9_.%-]+\/)+[A-Za-z0-9_.%-]+\.(?:png|jpg|jpeg|webp|svg)$/i;
const variants = new Set<SilverCratePrize["variant"]>([
  "vehicle",
  "booster",
  "spare",
  "wager",
  "order",
  "coins",
  "bars",
  "collectible",
]);
export type SilverCratePoolItem = SilverCratePrize & { id: string; weight: number };
export type SilverCratePool = {
  version: string;
  theme?: { title: string; image: string; background?: string; ribbon?: string };
  event?: { startsAt: string; endsAt: string };
  groups: { id: string; label: string; items: SilverCratePoolItem[] }[];
};
export type SilverCrateDraw = {
  saved?: boolean;
  prize: string;
  openedAt: number;
  artwork?: SilverCratePrize;
};
export type SilverCrateLedger = { records: SilverCrateDraw[] };

const mirroredVehicleRender =
  /^(https:\/\/assets\.mrtreasure\.cc\/war-thunder\/static\.encyclopedia\.warthunder\.com)\/images\/([a-z0-9_-]+\.png)$/i;
const prizePlaceholder =
  "https://assets.mrtreasure.cc/war-thunder/github/gszabi99/War-Thunder-Datamine/2a037b3a20184f5eaf50ed72d348ced485cb132c/atlases.vromfs.bin_u/gameuiskin/item_type_placeholder.svg";
const eventTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatSilverCrateEventTime(instant: string) {
  return eventTime.format(new Date(instant));
}

function validEventTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value))
    return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value.replace("Z", ".000Z");
}

export function silverCrateArtworkSources(image: string, variant: SilverCratePrize["variant"]) {
  const vehicle = variant === "vehicle" ? mirroredVehicleRender.exec(image) : null;
  return [
    ...new Set([
      image,
      vehicle ? `${vehicle[1]}/slots/${vehicle[2]}` : `${image}?retry=1`,
      prizePlaceholder,
    ]),
  ];
}

export function silverCrateProbability(weight: number) {
  return `${weight / (totalWeight / 100)}%`;
}

export function silverCrateDistribution(pool: SilverCratePool) {
  return pool.groups
    .map(({ id, label, items }) => ({
      id,
      label,
      weight: items.reduce((total, prize) => total + prize.weight, 0),
    }))
    .sort((left, right) => right.weight - left.weight);
}

function validArtworkURL(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 600 &&
    artworkURL.test(value) &&
    !value.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))
  );
}

export function silverCrateVehicle(prize: SilverCratePrize) {
  if (prize.variant !== "vehicle") return;
  const id = prize.vehicle ?? mirroredVehicleRender.exec(prize.image ?? "")?.[2].slice(0, -4);
  if (!id || !identifier.test(id)) return;
  const country =
    prize.country ??
    (Object.hasOwn(legacyCountries, id)
      ? legacyCountries[id as keyof typeof legacyCountries]
      : undefined);
  if (country && identifier.test(country)) return { id, country };
  return undefined;
}

function publicArtwork(value: unknown): SilverCratePrize | undefined {
  const item = value as Partial<SilverCratePrize> | null;
  if (
    !item ||
    typeof item.name !== "string" ||
    !item.name.trim() ||
    item.name.length > 240 ||
    !validArtworkURL(item.image) ||
    (item.imageKind !== "prize" && item.imageKind !== "category") ||
    !item.variant ||
    !variants.has(item.variant)
  )
    return undefined;
  const prize = {
    name: item.name,
    image: item.image,
    imageKind: item.imageKind,
    variant: item.variant,
  };
  if (
    item.variant === "vehicle" &&
    typeof item.vehicle === "string" &&
    identifier.test(item.vehicle) &&
    typeof item.country === "string" &&
    identifier.test(item.country)
  ) {
    return { ...prize, vehicle: item.vehicle, country: item.country };
  }
  const rates = boosterRates(prize);
  return rates?.some((rate) => item.number === `+${rate}%`)
    ? { ...prize, number: item.number }
    : prize;
}

export function readSilverCratePool(value: unknown): SilverCratePool | undefined {
  const source = value as Partial<SilverCratePool> | null;
  if (
    !source ||
    typeof source.version !== "string" ||
    !identifier.test(source.version) ||
    !Array.isArray(source.groups) ||
    !source.groups.length ||
    source.groups.length > 24
  )
    return undefined;
  const groups = [];
  const groupIDs = new Set<string>();
  const prizeIDs = new Set<string>();
  let weight = 0;
  for (const group of source.groups) {
    if (
      !group ||
      typeof group.id !== "string" ||
      !identifier.test(group.id) ||
      groupIDs.has(group.id) ||
      typeof group.label !== "string" ||
      !group.label.trim() ||
      group.label.length > 40 ||
      !Array.isArray(group.items) ||
      !group.items.length ||
      group.items.length + prizeIDs.size > maximumPrizes
    )
      return undefined;
    groupIDs.add(group.id);
    const items = [];
    for (const item of group.items) {
      const artwork = publicArtwork(item);
      if (
        !artwork ||
        typeof item.id !== "string" ||
        !identifier.test(item.id) ||
        prizeIDs.has(item.id) ||
        !Number.isSafeInteger(item.weight) ||
        item.weight < 1 ||
        item.weight > totalWeight
      )
        return undefined;
      prizeIDs.add(item.id);
      weight += item.weight;
      items.push({ ...artwork, id: item.id, weight: item.weight });
    }
    groups.push({ id: group.id, label: group.label, items });
  }
  if (weight !== totalWeight) return undefined;
  const event = source.event;
  const theme = source.theme;
  if (
    theme !== undefined &&
    (!theme ||
      typeof theme.title !== "string" ||
      !theme.title.trim() ||
      theme.title.length > 80 ||
      !validArtworkURL(theme.image))
  )
    return undefined;
  return {
    version: source.version,
    ...(theme
      ? {
          theme: {
            title: theme.title,
            image: theme.image,
            ...(validArtworkURL(theme.background) ? { background: theme.background } : {}),
            ...(validArtworkURL(theme.ribbon) ? { ribbon: theme.ribbon } : {}),
          },
        }
      : {}),
    groups,
    ...(validEventTime(event?.startsAt) &&
    validEventTime(event?.endsAt) &&
    event.startsAt < event.endsAt
      ? { event: { startsAt: event.startsAt, endsAt: event.endsAt } }
      : {}),
  };
}

export function readSilverCrateLedger(serialized: string | null): SilverCrateLedger {
  try {
    const value: unknown = JSON.parse(serialized ?? "null");
    const saved = value as Partial<SilverCrateLedger> | null;
    const entries: unknown[] = Array.isArray(value)
      ? value
      : Array.isArray(saved?.records)
        ? saved.records
        : [];
    const records = entries.flatMap((entry) => {
      const draw = entry as Partial<SilverCrateDraw> | null;
      if (
        !draw ||
        typeof draw.prize !== "string" ||
        !identifier.test(draw.prize) ||
        typeof draw.openedAt !== "number" ||
        !Number.isSafeInteger(draw.openedAt) ||
        draw.openedAt <= 0 ||
        draw.openedAt > 8.64e15
      )
        return [];
      const artwork = publicArtwork(draw.artwork);
      if (!artwork && !Object.hasOwn(silverCrateDemoPrizes, draw.prize)) return [];
      return [
        {
          ...(draw.saved === true ? { saved: true } : {}),
          prize: draw.prize,
          openedAt: draw.openedAt,
          ...(artwork ? { artwork } : {}),
        },
      ];
    });
    return retainRecords(records);
  } catch {
    return { records: [] };
  }
}

function retainRecords(records: SilverCrateDraw[]): SilverCrateLedger {
  let recent = 0;
  return { records: records.filter((record) => record.saved || ++recent <= maximumRecords) };
}

export function toggleSilverCrateRecord(
  ledger: SilverCrateLedger,
  index: number,
): SilverCrateLedger {
  return {
    records: ledger.records.map((record, i) =>
      i === index ? { ...record, saved: !record.saved } : record,
    ),
  };
}

export function clearSilverCrateRecords(ledger: SilverCrateLedger): SilverCrateLedger {
  return { records: ledger.records.filter((record) => record.saved) };
}

export function addSilverCrateRecord(
  ledger: SilverCrateLedger,
  draw: SilverCrateDraw,
): SilverCrateLedger {
  return retainRecords([draw, ...ledger.records]);
}

export function silverCrateRecordArtwork(draw: SilverCrateDraw): SilverCratePrize | undefined {
  return (
    draw.artwork ??
    (Object.hasOwn(silverCrateDemoPrizes, draw.prize)
      ? silverCrateDemoPrizes[draw.prize as keyof typeof silverCrateDemoPrizes]
      : undefined)
  );
}

export function readSilverCrateDraw(value: unknown, openedAt = Date.now()) {
  const data = value as { prize?: { id?: unknown }; permit?: unknown } | null;
  const prize = data?.prize;
  const artwork = publicArtwork(prize);
  const permit = data?.permit;
  if (
    !artwork ||
    typeof prize?.id !== "string" ||
    !identifier.test(prize.id) ||
    (permit !== undefined &&
      (typeof permit !== "string" || !/^\d{10,12}\.[A-Za-z0-9_-]{32,128}$/.test(permit)))
  )
    return null;
  return {
    draw: { prize: prize.id, openedAt, artwork: resolveBooster(artwork, Math.random) },
    permit,
  };
}

export function readSilverCrateOpening(value: unknown, count: number, openedAt = Date.now()) {
  if (!Number.isInteger(count) || count < 1 || count > 10) return null;
  if (count === 1) {
    const result = readSilverCrateDraw(value, openedAt);
    return result && { draws: [result.draw], permit: result.permit };
  }
  const data = value as { prizes?: unknown[]; permit?: unknown } | null;
  if (!Array.isArray(data?.prizes) || data.prizes.length !== count) return null;
  const draws: SilverCrateDraw[] = [];
  for (const prize of data.prizes) {
    const result = readSilverCrateDraw({ prize, permit: data.permit }, openedAt);
    if (!result) return null;
    draws.push(result.draw);
  }
  return { draws, permit: data.permit as string | undefined };
}

export function drawSilverCrate(
  pool: SilverCratePool,
  random = Math.random,
  openedAt = Date.now(),
): SilverCrateDraw | null {
  const sample = random();
  if (!(sample >= 0 && sample < 1)) return null;
  let threshold = Math.floor(sample * totalWeight);
  for (const group of pool.groups) {
    for (const { id, weight, ...artwork } of group.items) {
      if (threshold < weight)
        return { prize: id, openedAt, artwork: resolveBooster(artwork, random) };
      threshold -= weight;
    }
  }
  return null;
}

export const silverCrateReelTimings = { fade: 700, center: 500, skip: 500 } as const;

export function createSilverCrateDemo(
  run: number,
  outcome?: SilverCratePrize,
  pool?: SilverCratePool,
) {
  const result = outcome ?? null;
  const groups = pool?.groups ?? [];
  const reel: SilverCratePrize[] = groups.length
    ? Array.from({ length: reelLength }, (_, index) => {
        if (index === targetSlot && result) return result;
        const group = groups[(index + run * 3) % groups.length];
        const item =
          group.items[(run * 5 + Math.floor(index / groups.length)) % group.items.length];
        return resolveBooster(item, () => ((run * 11 + index * 7) % 31) / 31);
      })
    : [];
  const rollTime = 5750 + (run % 3) * 500;
  const centerPosition = 1.5 - targetSlot;
  return {
    result,
    reel,
    targetSlot,
    centerPosition,
    rollTime,
    duration: rollTime + silverCrateReelTimings.center,
    edgeOffset: stopOffsets[run % stopOffsets.length],
  };
}
