import { t, vehicleName } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useGaijin } from "./GaijinContext";
import { personalVehicleResearchDisplay } from "./vehicle-research-display";
import reportAssets from "../data/player-report-assets.json";
import { useVehicleFacts, withVehicleFacts } from "./vehicle-catalog";
import bootstrap from "./generated/bootstrap.json";
import cardTheme from "../data/vehicle-card-theme.json";
import acquisitionRegistry from "../data/vehicle-acquisition.json";
import roleIcons from "../data/vehicle-role-icons.json";
import type { CSSProperties } from "react";
import type { Catalog, Mode, PackPrice, MarketPrice, Vehicle } from "./models";
import { useAccountWorkspace } from "./workspace-context";
import { VehicleThumbnail } from "./VehicleThumbnail";
import { compactResearchPoints } from "./research-number-format";
import { format } from "./quotes";
import { cnyPrice } from "./PackPrice";
import { rating } from "./vehicle-labels";
import { marketPriceLabel } from "./MarketPrice";
import { vehicleRelease, newVehicleIcon } from "./vehicle-release";
import { goldenEagleQuote } from "./vehicle-golden-eagles";

/** A display adapter accepts only known facts; no country data is fetched by a tile. */
export type VehicleTileUnit = Pick<Vehicle, "id" | "name"> & {
  release?: Vehicle["release"];
  dataminePreview?: Vehicle["dataminePreview"];
  nameEn?: string;
  nameRu?: string | null;
  nameJa?: string | null;
  nameZhCN?: string | null;
  premium?: boolean;
  kind?: string | null;
  role?: string | null;
  br?: Vehicle["br"];
  rank?: string | null;
  rp?: number | null;
  price?: number | null;
  ge?: number | null;
  packPrice?: PackPrice;
  marketPrice?: MarketPrice;
  acquisition?: Vehicle["acquisition"];
  wikiDetails?: Vehicle["wikiDetails"];
  gePrice?: Vehicle["gePrice"];
  imageUrl?: string;
  thumbnailUrl?: string;
  image?: string;
  thumbnail?: string;
  store?: string | null;
  market?: string | null;
  side?: Vehicle["side"];
};
export function VehicleTile({
  unit: suppliedUnit,
  catalog = bootstrap,
  mode = "rb",
  selected = false,
  onSelect,
  href,
  owned: ownedOverride,
  shopCard,
  folder,
  folderName,
  researchLocked,
  disabled = false,
  className = "",
  modeRating,
  packQuote,
  footerLabel,
  showRank = false,
  showCaption = true,
  showAcquisition = true,
  showPackPrice = true,
  countryLabel,
  country,
  countryFlag,
  newVehicle,
  showResearchProgress = false,
}: {
  unit: VehicleTileUnit;
  catalog?: Pick<Catalog, "kinds" | "roles">;
  mode?: Mode;
  selected?: boolean;
  onSelect?: () => void;
  /** Optional trusted destination for read-only vehicle listings. */
  href?: string;
  owned?: boolean;
  shopCard?: boolean;
  folderName?: string;
  folder?: readonly VehicleTileUnit[];
  researchLocked?: "rank" | "prerequisite";
  disabled?: boolean;
  className?: string;
  modeRating?: string;
  packQuote?: { amountCents: number | null; checkedAt: string | null };
  footerLabel?: string;
  /** Adds rank to the shared right caption; tree rank bands can leave it hidden. */
  showRank?: boolean;
  /** Hide repeated country/rank captions in listings already grouped by rank. */
  showCaption?: boolean;
  /** Whether to display RP, GE or acquisition type in the card body. */
  showAcquisition?: boolean;
  /** Keep acquisition type visible while omitting the external pack quote. */
  showPackPrice?: boolean;
  /** Omit when the surrounding page already identifies the country. */
  countryLabel?: string;
  /** Optional in-card country identity; does not load another country payload. */
  country?: string;
  /** Verified display identity supplied by a caller that already has flag evidence. */
  countryFlag?: { id: string; url: string; name: string };
  /** Folder cards advertise new members even when their primary member is older. */
  newVehicle?: boolean;
  /** Battle history uses the earned RP snapshot, never current research progress. */
  showResearchProgress?: boolean;
}) {
  useLocale();
  const facts = useVehicleFacts();
  const unit =
    suppliedUnit.br && suppliedUnit.role ? suppliedUnit : withVehicleFacts(suppliedUnit, facts);
  const workspace = useAccountWorkspace();
  const owned = ownedOverride ?? !!workspace?.ownedVehicleIds.has(unit.id);
  const { profile: gaijinProfile, progressById } = useGaijin();
  // A purchased folder leader keeps its plate; the next member supplies the research cost.
  const pendingMembers =
    folderName && owned && workspace
      ? folder?.filter((v) => !workspace.ownedVehicleIds.has(v.id))
      : undefined;
  const target =
    pendingMembers?.find((v) => gaijinProfile?.current.some((row) => row.id === v.id)) ??
    pendingMembers?.[0] ??
    unit;
  const targetOwned = owned && target.id === unit.id;
  const { remainingRp, pendingPurchaseSl } = showResearchProgress
    ? personalVehicleResearchDisplay(target, progressById.get(target.id), targetOwned)
    : {};
  const displayedRp = remainingRp ?? target.rp;
  const geQuote = goldenEagleQuote(unit);
  const researchActive =
    showResearchProgress && gaijinProfile
      ? gaijinProfile.current.some((row) => row.id === target.id)
      : undefined;
  const release = vehicleRelease(facts.get(unit.id) ?? unit);
  const showNew = !release.preview && (newVehicle ?? release.isNew);
  const premium =
    unit.premium || unit.kind === "gold" || unit.kind === "pack" || unit.kind === "premium";
  const elite = folder
    ? folder.every(
        (member) => workspace?.ownedVehicleIds.has(member.id) && workspace.eliteIds.has(member.id),
      )
    : owned && workspace?.eliteIds.has(unit.id);
  const previewSpade = shopCard && !folder && !owned && premium;
  const hasTalisman = (member: VehicleTileUnit) =>
    member.premium ||
    member.kind === "gold" ||
    member.kind === "pack" ||
    member.kind === "premium" ||
    workspace?.talismans.has(member.id);
  const talisman = folder
    ? folder.some(hasTalisman)
    : premium || (owned && workspace?.talismans.has(unit.id));
  const partialTalisman = folder && talisman && !folder.every(hasTalisman);
  const research =
    unit.side === "research" ||
    ["normal", "research", "squadron"].includes(unit.kind || "") ||
    (unit.kind == null && unit.rp != null);
  const researched = research && (owned || remainingRp === 0);
  const shopState = owned
    ? "owned"
    : !research
      ? undefined
      : researched
        ? "canBuy"
        : researchActive
          ? "researching"
          : researchLocked
            ? "locked"
            : remainingRp != null && unit.rp != null && remainingRp < unit.rp
              ? "paused"
              : "canResearch";
  const researchProgress =
    research &&
    !targetOwned &&
    (remainingRp !== undefined || (shopCard && !!gaijinProfile && pendingPurchaseSl == null)) &&
    displayedRp != null &&
    displayedRp > 0 &&
    target.rp != null &&
    target.rp > 0
      ? { value: target.rp - displayedRp, max: target.rp }
      : undefined;
  const special =
    !research &&
    !premium &&
    unit.kind !== "squadron" &&
    (unit.side === "special" || unit.kind === "special" || unit.kind === "market");
  const market =
    unit.kind === "market" || !!unit.market || cardTheme.marketIconIds.includes(unit.id);
  // Acquisition identity must also work with saved country snapshots that
  // predate this metadata. Keep the verified registry authoritative for awards.
  const registeredAcquisition = (
    acquisitionRegistry.vehicles as Record<string, Vehicle["acquisition"]>
  )[unit.id];
  const acquisition = registeredAcquisition ?? unit.acquisition;
  const tournament = !market && acquisition?.kind === "tournament";
  const acquisitionLabel = tournament
    ? t("赛事")
    : (acquisition?.label ? t(acquisition.label) : "") || (premium ? t("高级") : t("特殊"));
  const availability =
    !market && unit.kind !== "pack" && acquisition?.availabilityLabel
      ? t(acquisition.availabilityLabel)
      : undefined;
  const name = folderName || vehicleName(unit);
  const price = unit.packPrice;
  const quotedCents =
    packQuote && Number.isSafeInteger(packQuote.amountCents) && (packQuote.amountCents ?? 0) > 0
      ? packQuote.amountCents
      : null;
  const packCents = quotedCents ?? (price?.status === "priced" ? price.amountCents : null);
  const packDate = quotedCents !== null ? packQuote?.checkedAt : price?.checkedAt;
  const role =
    unit.role === "spaa"
      ? "aa"
      : unit.role === "tank_destroyer"
        ? "td"
        : unit.role === "heavy_tank"
          ? "heavy"
          : unit.role === "medium_tank"
            ? "medium"
            : unit.role === "light_tank"
              ? "light"
              : "other";
  const roleIconKey = roleIcons.roles[unit.role as keyof typeof roleIcons.roles];
  const roleIcon = roleIconKey
    ? roleIcons.icons[roleIconKey as keyof typeof roleIcons.icons].url
    : null;
  const exact = research
    ? pendingPurchaseSl != null
      ? t("待购买 {0} 银狮", [format(pendingPurchaseSl)])
      : target.rp === 0
        ? t("无需研发")
        : displayedRp === 0
          ? t("待购买")
          : displayedRp == null
            ? t("研发点 —")
            : remainingRp != null
              ? t("剩余 {0} RP", [format(displayedRp)])
              : `${format(displayedRp)} RP`
    : unit.kind === "gold"
      ? geQuote.amount == null
        ? t("暂无报价")
        : `${format(geQuote.amount)} GE${geQuote.sale ? " · "+t("活动价") : ""}`
      : tournament
        ? `${acquisition!.label} · ${acquisition!.reason}`
        : acquisition?.label
          ? `${acquisition.label} · ${acquisition.reason}`
          : premium
            ? t("高级载具")
            : t(catalog.kinds[unit.kind || ""] || t("特殊载具"));
  const displayCountry =
    countryFlag?.name ||
    countryLabel ||
    (country ? bootstrap.countries[country as keyof typeof bootstrap.countries] || country : "");
  const caption = [displayCountry, footerLabel, showRank && unit.rank ? `Rank ${unit.rank}` : null]
    .filter(Boolean)
    .join(" · ");
  const Element = onSelect ? "button" : href ? "a" : "span";
  const mediaUnit = {
    ...unit,
    imageUrl: unit.imageUrl || unit.image,
    thumbnailUrl: unit.thumbnailUrl || unit.thumbnail,
  };
  return (
    <Element
      className={`vehicle-card wt-game-card ${premium ? "is-premium" : ""} ${special ? "is-special" : ""} ${market ? "is-market" : ""} ${tournament ? "is-tournament" : ""} ${owned ? "is-owned" : ""} ${research && remainingRp === 0 && !owned ? "is-researched" : ""} ${unit.kind === "squadron" ? "is-squadron" : ""} ${selected ? "is-selected" : ""} ${className}`}
      role={onSelect || href ? undefined : "group"}
      href={onSelect ? undefined : href}
      target={!onSelect && href ? "_blank" : undefined}
      rel={!onSelect && href ? "noreferrer" : undefined}
      data-tree-card={shopCard || undefined}
      data-kind={unit.kind || "unknown"}
      data-country={country || undefined}
      data-flag={countryFlag?.id}
      data-owned={owned || undefined}
      data-elite={elite || undefined}
      data-shop-state={shopState}
      data-lock={shopState === "locked" ? researchLocked : undefined}
      disabled={onSelect ? disabled : undefined}
      type={onSelect ? "button" : undefined}
      style={
        {
          "--wt-game-owned-icon": `url("${cardTheme.icons.owned}")`,
          ...(tournament
            ? {
                "--wt-tournament-background": owned
                  ? cardTheme.championship.ownedBackground
                  : cardTheme.championship.background,
                "--wt-tournament-border": cardTheme.championship.border,
                "--wt-tournament-top": cardTheme.championship.topLine,
              }
            : {}),
          ...(market
            ? {
                "--wt-market-background": owned
                  ? cardTheme.market.ownedBackground
                  : cardTheme.market.background,
                "--wt-market-crown": cardTheme.market.crown,
                "--wt-market-bottom": cardTheme.market.bottom,
                "--wt-market-border": cardTheme.market.border,
                "--wt-market-top": cardTheme.market.topLine,
                "--wt-market-highlight": cardTheme.market.highlight,
              }
            : {}),
        } as CSSProperties
      }
      onClick={onSelect}
      aria-label={
        (showAcquisition
          ? `${name}，${country ? (countryFlag?.name || countryLabel || bootstrap.countries[country as keyof typeof bootstrap.countries] || country) + "，" : ""}Rank ${unit.rank || "—"}${owned ? t("，已拥有") : ""}，${exact}${onSelect ? t("，查看载具详情") : ""}`
          : `${name}${owned ? t("，已拥有") : ""}${onSelect ? t("，查看载具详情") : ""}`) +
        (showNew ? t("，新载具") : "") +
        (release.preview ? t("，解包预览") : "")
      }
      title={shopCard ? undefined : `${showAcquisition ? `${name} · ${exact}` : name}${showNew ? t(" · 新载具") : ""}${release.preview ? t(" · 解包预览，参数可能调整") : ""}`}
    >
      {(showNew || release.preview) && (
        <img
          className={release.preview ? "wt-game-new is-preview" : "wt-game-new"}
          src={newVehicleIcon}
          width={50}
          height={50}
          alt={release.preview ? t("解包预览") : t("新载具")}
          draggable={false}
        />
      )}
      {shopCard && <span className="wt-tree-highlight" aria-hidden="true" />}
      {elite && (
        <span className="wt-game-owned" title={shopCard ? undefined : t("精英")} aria-label={t("精英")} />
      )}
      {previewSpade && <span className="wt-game-owned" aria-hidden="true" />}
      {folderName && folder?.[1] ? (
        <span className="wt-folder-pair" aria-hidden="true">
          <VehicleThumbnail unit={mediaUnit} />
          <VehicleThumbnail unit={folder[1]} />
        </span>
      ) : (
        <VehicleThumbnail unit={mediaUnit} />
      )}
      <span
        className={`unit-name ${name.length > 17 ? "is-long" : ""}`}
        title={shopCard ? undefined : name}
      >
        {name}
      </span>
      <span className={`wt-game-card-bottom${researchProgress ? " has-research-progress" : ""}`}>
        {showAcquisition && shopState !== "locked" && !(shopCard && targetOwned && research) && (
          <span
            className="wt-game-card-cost"
            title={shopCard ? undefined : exact}
            data-research-active={researchActive}
          >
            {researchProgress && (
              <progress
                className="wt-game-research-progress"
                value={researchProgress.value}
                max={researchProgress.max}
                aria-label={t("载具研发进度")}
                data-research-active={researchActive}
              />
            )}
            {research ? (
              <>
                {pendingPurchaseSl != null
                  ? compactResearchPoints(pendingPurchaseSl)
                  : target.rp === 0
                    ? t("无需研发")
                    : displayedRp == null
                      ? "—"
                      : displayedRp === 0
                        ? remainingRp === 0
                          ? t("待购买")
                          : t("初始")
                        : shopCard
                          ? String(displayedRp).replace(/(\d)(\d{4})$/, "$1,$2")
                          : compactResearchPoints(displayedRp)}
                {(pendingPurchaseSl != null || displayedRp !== 0) && (
                  <img
                    className="wt-game-currency"
                    src={
                      pendingPurchaseSl != null ? reportAssets.silverLionsIcon : cardTheme.icons.rp
                    }
                    width={18}
                    height={18}
                    alt={pendingPurchaseSl != null ? t("银狮") : t("研发点")}
                  />
                )}
              </>
            ) : unit.kind === "gold" ? (
              <>
                {geQuote.amount == null ? "—" : format(geQuote.amount)}
                <img
                  className="wt-game-currency is-ge"
                  src={cardTheme.icons.ge}
                  width={20}
                  height={20}
                  alt={t("金鹰")}
                />
              </>
            ) : unit.kind === "pack" ? (
              unit.packPrice?.availability === "preorder" ? (
                t("预购礼包")
              ) : (
                t("礼包")
              )
            ) : market ? (
              <img
                className="wt-game-currency is-gjn"
                src={cardTheme.icons.gjn}
                width={24}
                height={24}
                alt="Gaijin Coin"
              />
            ) : tournament ? (
              t("赛事")
            ) : (
              acquisitionLabel
            )}
          </span>
        )}
        <span className="wt-game-card-br">{modeRating ?? rating(unit, mode)}</span>
        {(roleIcon || role !== "other") && (
          <span
            className={`wt-game-role ${roleIcon ? "is-symbol" : role}`}
            data-role={role}
            style={
              roleIcon
                ? { maskImage: `url("${roleIcon}")`, WebkitMaskImage: `url("${roleIcon}")` }
                : undefined
            }
            title={shopCard ? undefined : t(catalog.roles[unit.role || ""] || t("常规载具"))}
            aria-label={t(catalog.roles[unit.role || ""] || t("常规载具"))}
          />
        )}
      </span>
      {talisman && (
        <img
          className="wt-game-talisman"
          data-incomplete={partialTalisman || undefined}
          src={cardTheme.icons.talisman}
          width={26}
          height={26}
          alt={t("护身符")}
        />
      )}
      {showCaption && caption && (
        <span className="wt-game-card-caption" title={shopCard ? undefined : caption}>
          {(displayCountry || footerLabel) && (
            <span className="wt-game-card-caption-context">
              {[displayCountry, footerLabel].filter(Boolean).join(" · ")}
            </span>
          )}
          {showRank && unit.rank && (
            <span className="wt-game-card-caption-rank">Rank {unit.rank}</span>
          )}
        </span>
      )}
      {showAcquisition && showPackPrice && unit.kind === "pack" && (
        <span
          className="wt-game-pack-price"
          title={
            shopCard
              ? undefined
              : t("{0} · 价格核对于 {1}", [price?.title || name,packDate?.slice(0, 10) || "—"])
          }
        >
          <small>{t("整包")}</small>
          {packCents != null ? cnyPrice(packCents) : t("暂无报价")}
        </span>
      )}
      {showAcquisition && showPackPrice && market && unit.kind !== "pack" && (
        <span
          className="wt-game-pack-price"
          title={shopCard ? undefined : t("{0} · 核对于 {1}", [unit.marketPrice?.quoteKind === "user-reference-limit" ? t("估值参考上限") : "最低挂售价",unit.marketPrice?.checkedAt.slice(0, 10) || "—"])}
        >
          <small>
            {unit.marketPrice?.quoteKind === "user-reference-limit" ? t("参考上限") : t("交易所")}
          </small>
          {marketPriceLabel(unit.marketPrice)}
        </span>
      )}
      {showAcquisition && showPackPrice && availability && (
        <span
          className="wt-game-pack-price is-availability"
          title={shopCard ? undefined : acquisition?.availabilityReason || acquisition?.reason}
        >
          <small>{availability}</small>
        </span>
      )}
    </Element>
  );
}
