import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addSilverCrateRecord,
  toggleSilverCrateRecord,
  clearSilverCrateRecords,
  createSilverCrateDemo,
  drawSilverCrate,
  formatSilverCrateEventTime,
  readSilverCrateDraw,
  readSilverCrateOpening,
  readSilverCrateLedger,
  readSilverCratePool,
  silverCrateArtworkSources,
  silverCrateDemoPrizes,
  silverCrateDistribution,
  silverCrateProbability,
  silverCrateRecordArtwork,
  silverCrateVehicle,
} from "../src/silver-crate-demo.ts";

const image =
  "https://assets.mrtreasure.cc/war-thunder/static.encyclopedia.warthunder.com/images/ussr_is_7.png";
const payload = {
  version: "test-v1",
  groups: [
    {
      id: "vehicles",
      label: "载具",
      items: [
        { id: "is7", name: "IS-7", variant: "vehicle", image, imageKind: "prize", weight: 10 },
      ],
    },
    {
      id: "consumables",
      label: "道具",
      items: [
        {
          id: "coins",
          name: "银狮",
          variant: "coins",
          image,
          imageKind: "category",
          weight: 999990,
        },
      ],
    },
  ],
};

function fixture() {
  const pool = readSilverCratePool(payload);
  assert.ok(pool);
  return pool;
}

test("official event dates use Beijing time without affecting legacy prize pools", () => {
  const event = { startsAt: "2026-08-27T11:00:00Z", endsAt: "2026-09-25T11:00:00Z" };
  assert.deepEqual(readSilverCratePool({ ...payload, event })?.event, event);
  assert.equal(formatSilverCrateEventTime(event.startsAt), "2026/08/27 19:00");
  assert.equal(formatSilverCrateEventTime(event.endsAt), "2026/09/25 19:00");
  assert.equal(fixture().event, undefined);
  assert.equal(
    readSilverCratePool({ ...payload, event: { ...event, startsAt: "2026-02-31T11:00:00Z" } })
      ?.event,
    undefined,
  );
  assert.equal(
    readSilverCratePool({ ...payload, event: { startsAt: event.endsAt, endsAt: event.startsAt } })
      ?.event,
    undefined,
  );
});

test("the silver crate demo does not assign a prize before playback", () => {
  const theme = { title: "雪人", image };
  const pool = readSilverCratePool({ ...payload, theme });
  assert.ok(pool);
  assert.deepEqual(pool.theme, theme);
  const initial = createSilverCrateDemo(0, undefined, pool);
  assert.equal(initial.result, null);
  const samples = pool.groups.flatMap((group) => group.items);
  assert.ok(
    initial.reel.length &&
      initial.reel.every((prize) => samples.some((sample) => sample === prize)),
  );
  assert.equal(
    readSilverCratePool({ ...payload, theme: { ...theme, image: "https://example.org/a.png" } }),
    undefined,
  );
});

test("every displayed simulated probability matches the draw boundaries", () => {
  const pool = fixture();
  const prizes = pool.groups.flatMap(({ items }) => items);
  const total = prizes.reduce((weight, prize) => weight + prize.weight, 0);
  assert.equal(total, 1_000_000);
  assert.equal(silverCrateProbability(prizes[0].weight), "0.001%");
  let previous = 0;
  for (const prize of prizes) {
    assert.ok(
      Math.abs(
        Number.parseFloat(silverCrateProbability(prize.weight)) - (prize.weight * 100) / total,
      ) < 0.000001,
    );
    assert.equal(drawSilverCrate(pool, () => (previous + 0.5) / total, 10)?.prize, prize.id);
    previous += prize.weight;
    assert.equal(drawSilverCrate(pool, () => (previous - 0.5) / total, 10)?.prize, prize.id);
  }
  assert.equal(
    drawSilverCrate(pool, () => 1),
    null,
  );
});

test("the distribution sums the active pool weights by group and orders the totals", () => {
  const pool = fixture();
  const [coins] = pool.groups[1].items;
  coins.weight = 290_000;
  pool.groups[1].items.push({ ...coins, id: "other", weight: 709_990 });
  const distribution = silverCrateDistribution(pool);
  assert.deepEqual(
    distribution.map(({ label, weight }) => [label, silverCrateProbability(weight)]),
    [
      ["道具", "99.999%"],
      ["载具", "0.001%"],
    ],
  );
  assert.equal(
    distribution.reduce((total, group) => total + group.weight, 0),
    1_000_000,
  );
});

test("an unavailable vehicle render falls back to the same vehicle's mirrored slot before a placeholder", () => {
  const sources = silverCrateArtworkSources(image, "vehicle");
  assert.deepEqual(sources.slice(0, 2), [image, image.replace("/images/", "/slots/")]);
  assert.match(sources[2], /\/item_type_placeholder\.svg$/);
  const decoration = image.replace("/ussr_is_7.png", "/decoration.png");
  const decorationSources = silverCrateArtworkSources(decoration, "collectible");
  assert.equal(decorationSources[1], decoration + "?retry=1");
  assert.match(decorationSources[2], /\/item_type_placeholder\.svg$/);
});

test("offline draws have no local ticket limit and history remains bounded", () => {
  let ledger = readSilverCrateLedger('{"spent":20,"records":[]}');
  const pool = fixture();
  for (let iteration = 0; iteration < 105; iteration++) {
    const draw = drawSilverCrate(pool, () => 0.3, iteration + 1);
    assert.ok(draw);
    ledger = addSilverCrateRecord(ledger, draw);
  }
  assert.equal(ledger.records.length, 100);
  assert.equal(ledger.records[0].openedAt, 105);
  assert.deepEqual(readSilverCrateLedger(JSON.stringify(ledger)), ledger);
  assert.deepEqual(
    readSilverCrateLedger(
      '[null,{"prize":"__proto__","openedAt":1},{"prize":"coins","openedAt":0}]',
    ),
    { records: [] },
  );
});

test("legacy history and accepted server results keep their artwork without local billing state", () => {
  const legacy = readSilverCrateLedger('[{"prize":"coins","openedAt":18}]');
  assert.equal(silverCrateRecordArtwork(legacy.records[0]), silverCrateDemoPrizes.coins);
  const prize = fixture().groups[0].items[0];
  const permit = `1796029841.${"a".repeat(64)}`;
  const accepted = readSilverCrateDraw({ prize, permit }, 19);
  assert.ok(accepted);
  assert.equal(accepted.permit, permit);
  assert.equal(readSilverCrateDraw({ prize, permit: "invalid" }), null);
  assert.equal(
    readSilverCrateDraw({ prize: { ...prize, image: "https://outside.example/image.png" } }),
    null,
  );
  const result = silverCrateRecordArtwork(addSilverCrateRecord(legacy, accepted.draw).records[0]);
  assert.equal(result?.image, image);
  assert.equal(createSilverCrateDemo(2, result).result?.name, "IS-7");
});

test("ten prizes including duplicates share one permit and are recorded together", () => {
  const prizes = Array.from({ length: 10 }, () => payload.groups[0].items[0]);
  const permit = `1796029841.${"a".repeat(64)}`;
  const result = readSilverCrateOpening({ prizes, permit }, 10);
  assert.ok(result);
  assert.equal(result.permit, permit);
  assert.equal(result.draws.length, 10);
  assert.equal(readSilverCrateOpening({ prizes: prizes.slice(0, 4), permit }, 4)?.draws.length, 4);
  assert.equal(readSilverCrateOpening({ prizes: [...prizes, ...prizes] }, 20), null);
  assert.equal(readSilverCrateOpening({ prizes: prizes.slice(1), permit }, 10), null);
  assert.equal(readSilverCrateOpening({ prizes: [...prizes.slice(1), null], permit }, 10), null);
});

test("both simulated booster tiers survive saving and reopening a batch", () => {
  const prizes = ["rp", "wp"].map((kind) => ({
    ...payload.groups[0].items[0],
    id: kind,
    variant: "booster",
    image: image.replace("ussr_is_7.png", `items_booster_${kind}.png`),
  }));
  for (const prize of prizes) {
    const pool = readSilverCratePool({
      ...payload,
      groups: [{ ...payload.groups[0], items: [{ ...prize, weight: 1_000_000 }] }],
    });
    assert.ok(pool);
    assert.equal(drawSilverCrate(pool, () => 0.999999)?.artwork?.number, "+500%");
  }
  const batch = readSilverCrateOpening({ prizes }, 2);
  assert.ok(batch);
  for (const draw of batch.draws) assert.match(draw.artwork?.number ?? "", /^\+\d+%$/);
  const restored = readSilverCrateLedger(JSON.stringify({ records: batch.draws }));
  assert.deepEqual(restored.records, batch.draws);
});

test("vehicle details survive pool rotation and legacy records resolve by verified image ID", () => {
  const prize = payload.groups[0].items[0];
  const published = {
    ...prize,
    vehicle: "h-75m_china",
    country: "china",
    image: image.replace("ussr_is_7", "new_render"),
  };
  const result = readSilverCrateDraw({ prize: published });
  assert.ok(result);
  const saved = readSilverCrateLedger(JSON.stringify({ records: [result.draw] }));
  assert.deepEqual(silverCrateVehicle(saved.records[0].artwork!), {
    id: "h-75m_china",
    country: "china",
  });
  assert.deepEqual(silverCrateVehicle(readSilverCrateDraw({ prize })!.draw.artwork!), {
    id: "ussr_is_7",
    country: "ussr",
  });
});

test("saved prizes survive identical draws, rotation and local clearing until unmarked", () => {
  const draw = { prize: "coins", openedAt: 1 };
  let ledger = toggleSilverCrateRecord({ records: [draw, draw] }, 1);
  for (let i = 2; i < 110; i++) ledger = addSilverCrateRecord(ledger, { ...draw, openedAt: i });
  const kept = clearSilverCrateRecords(readSilverCrateLedger(JSON.stringify(ledger)));
  assert.deepEqual(kept.records, [{ ...draw, saved: true }]);
  assert.deepEqual(clearSilverCrateRecords(toggleSilverCrateRecord(kept, 0)).records, []);
});
