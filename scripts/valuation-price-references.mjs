import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

function validPriceConfig(config, id, field) {
  return (
    typeof config?.field === "string" &&
    config.field.toLowerCase() === `${id}.${field}`.toLowerCase() &&
    /^[a-f0-9]{64}$/.test(config.sha256) &&
    /^https:\/\/raw\.githubusercontent\.com\/gszabi99\/War-Thunder-Datamine\/[a-f0-9]{40}\/char\.vromfs\.bin_u\/config\/wpcost\.blkx$/.test(
      config.source,
    )
  );
}

function isXboxQuote(url, productId) {
  return (
    /^[A-Z0-9]{12}$/.test(productId) &&
    url.hostname === "displaycatalog.mp.microsoft.com" &&
    url.pathname === "/v7.0/products" &&
    url.searchParams.get("bigIds") === productId &&
    url.searchParams.get("market") === "US"
  );
}

function isPlayStationQuote(url, productId) {
  return (
    /^UP\d{4}-CUSA\d{5}_00-[A-Z0-9]{16}$/.test(productId) &&
    url.hostname === "store.playstation.com" &&
    url.pathname === `/en-us/product/${productId}`
  );
}

function normalizedModelName(name) {
  return name?.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function usdReferenceCents(originalPrice, fx, id) {
  const amountCents = originalPrice?.regularAmountCents ?? originalPrice?.amountCents;
  if (
    originalPrice?.currency !== "USD" ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    fx?.pair !== "USD/CNY" ||
    !Number.isSafeInteger(fx.rateNumerator) ||
    !Number.isSafeInteger(fx.rateDenominator) ||
    fx.rateNumerator <= 0 ||
    fx.rateDenominator <= 0 ||
    !Number.isFinite(Date.parse(fx.publicationDate)) ||
    fx.sourceUrl !== "https://www.chinamoney.com.cn/chinese/bkccpr/" ||
    !/^[a-f0-9]{64}$/.test(fx.sourceSha256)
  )
    throw new Error(`Invalid USD pack price evidence: ${id}`);
  const divisor = 100n * BigInt(fx.rateDenominator);
  const converted =
    ((BigInt(amountCents) * BigInt(fx.rateNumerator) + divisor / 2n) / divisor) * 100n;
  return Number(converted);
}

// Historical acquisition prices apply only to account valuation. They do not
// change whether a vehicle is currently sold in the tree or shopping planner.
export function applyValuationPriceReferences(catalog, references) {
  if (references.schemaVersion !== 1 || !Array.isArray(references.vehicles))
    throw new Error("Invalid valuation price reference schema");
  const seen = new Set();
  for (const reference of references.vehicles) {
    const { id, channel, source, checkedAt, sha256 } = reference;
    const unit = catalog.units[id];
    const url = new URL(source);
    const xboxPack = channel === "pack" && reference.pack?.platform === "xbox";
    const playStationPack = channel === "pack" && reference.pack?.platform === "playstation";
    if (
      !unit ||
      seen.has(id) ||
      url.protocol !== "https:" ||
      (!["wiki.warthunder.com", "warthunder.com", "store.gaijin.net", "trade.gaijin.net"].includes(
        url.hostname,
      ) &&
        !(xboxPack && isXboxQuote(url, reference.pack.productId)) &&
        !(playStationPack && isPlayStationQuote(url, reference.pack.productId)) &&
        !(
          channel === "research" &&
          url.hostname === "forum.warthunder.com" &&
          url.pathname.startsWith("/t/")
        )) ||
      !Number.isFinite(Date.parse(checkedAt)) ||
      !/^[a-f0-9]{64}$/.test(sha256)
    )
      throw new Error(`Invalid valuation price evidence: ${id}`);
    seen.add(id);
    // A later verified current catalogue quote takes precedence over a
    // historical fallback. Explicit administrator policies are applied later
    // by the service and remain authoritative as well.
    if (
      !unit.valuationPriceReference &&
      ((unit.kind === "gold" && Number.isSafeInteger(unit.ge) && unit.ge > 0) ||
        (unit.pack?.status === "priced" && unit.pack.regularAmountCents > 0))
    )
      continue;
    if (channel === "research") {
      if (!Number.isSafeInteger(reference.rp) || reference.rp <= 0)
        throw new Error(`Invalid historical research price: ${id}`);
      if (reference.priceBasis === "same_model_research_estimate") {
        const sameModel = catalog.units[reference.sameModelId];
        const modelName = normalizedModelName(unit.name);
        if (
          !sameModel ||
          reference.sameModelId === id ||
          !modelName ||
          normalizedModelName(sameModel.name) !== modelName ||
          sameModel.category !== unit.category ||
          sameModel.side !== "research" ||
          sameModel.kind === "squadron" ||
          sameModel.valuationPriceReference ||
          sameModel.rp !== reference.rp ||
          sameModel.rpSource !== source ||
          source !== `https://wiki.warthunder.com/unit/${reference.sameModelId}`
        )
          throw new Error(`Invalid same-model research reference: ${id}`);
      } else if (!validPriceConfig(reference.researchConfig, id, "reqExp")) {
        throw new Error(`Invalid historical research price: ${id}`);
      }
      if (
        unit.market ||
        unit.store ||
        (unit.side === "research" && Number.isSafeInteger(unit.rp) && unit.rp >= 0)
      )
        continue;
      Object.assign(unit, {
        side: "research",
        parent: null,
        rp: reference.rp,
        rpSource: source,
        rpCheckedAt: checkedAt,
      });
    } else if (channel === "ge") {
      if (!Number.isSafeInteger(reference.ge) || reference.ge <= 0)
        throw new Error(`Invalid historical GE price: ${id}`);
      if (reference.priceBasis === "sale_period_game_config_ge_reference") {
        const config = reference.geConfig;
        const start = Date.parse(reference.salePeriod?.start);
        const end = Date.parse(reference.salePeriod?.end);
        const capturedAt = Date.parse(config?.capturedAt);
        if (!(start <= capturedAt && capturedAt < end) || !validPriceConfig(config, id, "costGold"))
          throw new Error(`Invalid in-period historical GE price evidence: ${id}`);
      }
      Object.assign(unit, {
        kind: "gold",
        ge: reference.ge,
        geSource: source,
        geCheckedAt: checkedAt,
        store: null,
        pack: null,
        market: null,
      });
    } else if (channel === "market") {
      if (url.hostname !== "trade.gaijin.net" || !url.pathname.startsWith("/market/1067/"))
        throw new Error(`Invalid official market item: ${id}`);
      Object.assign(unit, { kind: "market", market: source, store: null, pack: null, ge: null });
    } else if (channel === "pack") {
      const pack = reference.pack;
      const convertUsd =
        xboxPack || playStationPack || reference.priceBasis === "historical_usd_cny_reference";
      const regularAmountCents = convertUsd
        ? usdReferenceCents(reference.originalPrice, reference.fx, id)
        : pack?.regularAmountCents;
      const store = xboxPack
        ? isXboxQuote(url, pack.productId) &&
          `https://www.xbox.com/en-US/games/store/war-thunder/${pack.productId}`
        : playStationPack
          ? isPlayStationQuote(url, pack.productId) && source
          : /^\d+$/.test(pack?.productId) && `https://store.gaijin.net/story.php?id=${pack.productId}`;
      if (
        !pack ||
        pack.currency !== "CNY" ||
        !Number.isSafeInteger(regularAmountCents) ||
        regularAmountCents <= 0 ||
        (pack.regularAmountCents != null && pack.regularAmountCents !== regularAmountCents) ||
        !store ||
        !pack.title
      )
        throw new Error(`Invalid historical whole pack price: ${id}`);
      Object.assign(unit, {
        kind: "pack",
        ge: null,
        market: null,
        store,
        pack: {
          ...pack,
          status: "priced",
          regularAmountCents,
          amountCents: regularAmountCents,
          source,
          checkedAt,
          sha256,
        },
      });
    } else throw new Error(`Unknown valuation price channel: ${channel}`);
    unit.valuationPriceReference = reference;
  }
  return catalog;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2];
  const output = process.argv[3];
  if (!input || !output)
    throw new Error("Usage: node scripts/valuation-price-references.mjs <catalog> <output>");
  const catalog = JSON.parse(await readFile(input, "utf8"));
  const references = JSON.parse(
    await readFile(
      new URL("../data/account-valuation-price-references.json", import.meta.url),
      "utf8",
    ),
  );
  await writeFile(output, JSON.stringify(applyValuationPriceReferences(catalog, references)));
  console.log(`Applied ${references.vehicles.length} reviewed valuation price references`);
}
