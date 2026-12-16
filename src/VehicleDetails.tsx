import { t, vehicleName } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useCallback, useState } from "react";
import { useAccountWorkspace } from "./workspace-context";
import { VehicleActions } from "./components/VehicleActions";
import { VehicleOffer } from "./VehicleOffer";
import { VehicleTags } from "./VehicleTags";
import { VehicleTile } from "./VehicleTile";
import type { Catalog, Mode, Vehicle, ModificationData } from "./models";
import { VehicleImage } from "./VehicleImage";
import { VehicleWikiFacts } from "./VehicleWikiFacts";
import { VehicleBattleRatings } from "./VehicleBattleRatings";
import { VehiclePerformance } from "./VehiclePerformance";
import { VehicleLoadouts } from "./VehicleLoadouts";
import { GameIcon } from "./components/GameIcon";
import { GameLinkButton } from "./components/GameButton";
import { GameTabs, type GameTab } from "./components/GameTabs";
import { VehicleSaleCartAction } from "./VehicleSaleCartAction";
import { LoadoutRecommendations } from "./LoadoutRecommendations";
import { hasConfigurableLoadout } from "./loadouts";
import { VehicleGroundCombat } from "./VehicleGroundCombat";
import { VehicleEquipment } from "./VehicleEquipment";
import { vehicleRelease } from "./vehicle-release";
type DetailTab =
  | "tags"
  | "performance"
  | "statistics"
  | "equipment"
  | "loadouts"
  | "recommendations"
  | "information"
  | "route";
export function VehicleDetails({
  unit,
  catalog,
  country,
  category,
  mode,
  path,
  onImage,
  onVehicle,
  onParts,
  onSelect,
  onCompare,
  comparisonAdded = false,
  comparisonFull = false,
  modifications,
}: {
  unit: Vehicle;
  catalog: Catalog;
  country: string;
  category: string;
  mode: Mode;
  path: Vehicle[];
  onImage: () => void;
  onVehicle: () => void;
  onParts: () => void;
  onSelect: (id: string) => void;
  onCompare?: () => void;
  comparisonAdded?: boolean;
  comparisonFull?: boolean;
  modifications?: ModificationData;
}) {
  useLocale();
  const workspace = useAccountWorkspace();
  const owned = workspace?.ownedVehicleIds.has(unit.id) || false;
  const release = vehicleRelease(unit);
  const silverCost = unit.release?.silverCost ?? unit.dataminePreview?.silverCost;
  const performance = unit.wikiDetails?.performance;
  const checkedDate = (value: string | undefined) =>
    value && Number.isFinite(Date.parse(value)) ? value.slice(0, 10) : "时间未知";
  const performanceState =
    performance?.status === "available"
      ? "已采集公开性能资料"
      : performance?.status === "not_provided"
        ? "Wiki 未提供"
        : performance?.status === "parse_failed"
          ? "解析失败"
          : performance?.status === "none" || performance?.status === "not_applicable"
            ? "来源无适用性能数据"
            : "尚未采集";
  const [choice, setChoice] = useState<{ id: string; tab: DetailTab } | null>(null);
  const [resolved, setResolved] = useState<{ id: string; count: number } | null>(null);
  const onTagsResolved = useCallback(
    (count: number) => {
      setResolved((previous) =>
        previous?.id === unit.id && previous.count === count ? previous : { id: unit.id, count },
      );
    },
    [unit.id],
  );
  const setTab = (tab: DetailTab) => setChoice({ id: unit.id, tab });
  const [performanceMode, setPerformanceMode] = useState<"ab" | "rb">(mode === "ab" ? "ab" : "rb");
  const id = `vehicle-${unit.id}-sections`;
  const hasOffer = unit.kind === "gold" || unit.kind === "pack";
  const items: GameTab<DetailTab>[] = [
    { value: "tags", label: hasOffer ? t("标签与图集") : t("载具标签"), icon: "details" },
    { value: "performance", label: t("性能对比"), icon: "performance" },
    { value: "statistics", label: t("性能数值"), icon: "details" },
    { value: "equipment", label: t("装备与模块"), icon: "details" },
    ...(["aviation", "helicopters"].includes(category)
      ? [{ value: "loadouts" as const, label: t("武器挂载"), icon: "loadout" as const }]
      : []),
    ...(hasConfigurableLoadout(unit.wikiDetails?.loadouts)
      ? [{ value: "recommendations" as const, label: t("挂载推荐"), icon: "loadout" as const }]
      : []),
    { value: "information", label: t("资料与收益"), icon: "details" },
    ...(unit.side === "research"
      ? [{ value: "route" as const, label: t("研发路线"), icon: "route" as const }]
      : []),
  ];
  const ready = hasOffer || choice?.id === unit.id || resolved?.id === unit.id;
  const selectedTab =
    choice?.id === unit.id
      ? choice.tab
      : hasOffer || (resolved?.id === unit.id && resolved.count > 0)
        ? "tags"
        : "performance";
  const active = items.some((item) => item.value === selectedTab) ? selectedTab : "performance";
  return (
    <article className="detail wt-vehicle-sheet" aria-label={t("载具详情")}>
      <div className="wt-detail-hero">
        <button
          className="wt-detail-image"
          onClick={onImage}
          aria-label={`放大查看 ${vehicleName(unit)} 官方图片`}
        >
          <VehicleImage key={unit.id} unit={unit} />
          <span className="wt-detail-zoom" aria-hidden="true">
            <GameIcon name="external" />
          </span>
        </button>
        <div className="wt-detail-overview">
          <dl className="wt-detail-meta">
            {(unit.dataminePreview || unit.release?.status === "released") && (
              <div>
                <dt>{t("解包目录状态")}</dt>
                <dd>
                  {!release.preview
                    ? t("已实装 · 客户端配置资料")
                    : unit.packPrice?.availability === "preorder"
                      ? "商城已开放预购，载具待后续更新"
                      : unit.dataminePreview?.hiddenInGame
                        ? "游戏内隐藏条目"
                        : "候选条目，未确认实装"}
                  {unit.kind !== "pack" && silverCost != null && (
                    <small>
                      {release.preview ? t("候选购车费") : t("银狮购车费")}：
                      {silverCost.toLocaleString("zh-CN")} {t("银狮")}
                    </small>
                  )}
                </dd>
              </div>
            )}
            {unit.provenance && (
              <div>
                <dt>{t("本版新增资料")}</dt>
                <dd>
                  {unit.provenance.announcement && (
                    <>
                      <a href={unit.provenance.announcement} target="_blank" rel="noreferrer">
                        {t("官方更新公告")}
                      </a>{" "}
                      ·{" "}
                    </>
                  )}
                  <a href={unit.provenance.source} target="_blank" rel="noreferrer">
                    {unit.provenance.version} 游戏配置
                  </a>
                  <small>
                    {release.preview
                      ? `解包预览 · 未确认实装；候选日期 ${release.date?.slice(0, 10) || t("未知")}，参数与日期可能调整。`
                      : t("完整性能与挂点资料仍待核对")}
                  </small>
                </dd>
              </div>
            )}
            <div>
              <dt>{t("国家 / 军种")}</dt>
              <dd>
                {catalog.countries[country]} · {catalog.categories[category]}
              </dd>
            </div>
            <div>
              <dt>{t("阶级 / 类型")}</dt>
              <dd>
                Rank {unit.rank} ·{" "}
                {unit.role ? catalog.roles[unit.role] || unit.role : t("暂无资料")}
              </dd>
            </div>
            <div>
              <dt>{t("获取类别")}</dt>
              <dd>
                {unit.side === "research"
                  ? t("常规研发")
                  : catalog.kinds[unit.kind] || t("特殊载具")}
              </dd>
            </div>
            <div>
              <dt>{t("拥有状态")}</dt>
              <dd
                title={
                  workspace?.binding
                    ? `来自关联账号公开车库 · ${checkedDate(workspace.binding.fetchedAt)}`
                    : undefined
                }
              >
                {owned
                  ? t("已拥有 · 公开车库记录")
                  : workspace?.binding
                    ? t("公开车库未记录拥有")
                    : workspace?.ready
                      ? t("尚未关联游戏账号")
                      : t("拥有状态未确认")}
              </dd>
            </div>
            <div>
              <dt>{t("配件资料")}</dt>
              <dd>
                {modifications?.status === "verified"
                  ? `已核对 · ${checkedDate(modifications.checkedAt)}`
                  : t("暂无已核对资料")}
                {modifications?.status === "verified" &&
                  modifications.source.startsWith("https://") && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={modifications.source} target="_blank" rel="noopener noreferrer">
                        {t("来源 ↗")}
                      </a>
                    </>
                  )}
              </dd>
            </div>
            <div>
              <dt>{t("性能资料")}</dt>
              <dd>
                {performanceState}
                {performance && ` · ${checkedDate(performance.checkedAt)}`}
                {performance?.source.startsWith("https://") && (
                  <>
                    {" "}
                    ·{" "}
                    <a href={performance.source} target="_blank" rel="noopener noreferrer">
                      {t("来源 ↗")}
                    </a>
                  </>
                )}
              </dd>
            </div>
          </dl>
          <VehicleBattleRatings unit={unit} category={category} mode={mode} />
          <div className="wt-detail-actions">
            <VehicleActions
              onResearch={onVehicle}
              researchDisabled={unit.side !== "research"}
              onParts={onParts}
              compare={
                onCompare
                  ? { run: onCompare, added: comparisonAdded, full: comparisonFull }
                  : undefined
              }
              loadoutHref={
                hasConfigurableLoadout(unit.wikiDetails?.loadouts)
                  ? `#/loadouts?country=${encodeURIComponent(country)}&vehicle=${encodeURIComponent(unit.id)}`
                  : undefined
              }
            />
            <VehicleSaleCartAction
              key={`${country}:${category}:${unit.id}`}
              unit={unit}
              catalog={catalog}
              country={country}
              category={category}
            />
            {unit.store && (
              <GameLinkButton
                tone="ghost"
                icon="store"
                href={unit.store}
                target="_blank"
                rel="noreferrer"
              >
                {t("官方礼包 ↗")}
              </GameLinkButton>
            )}
            {unit.market && (
              <GameLinkButton
                tone="ghost"
                icon="external"
                href={unit.market}
                target="_blank"
                rel="noreferrer"
              >
                {t("市场 ↗")}
              </GameLinkButton>
            )}
          </div>
        </div>
      </div>
      <GameTabs
        id={id}
        label={t("载具详情内容")}
        value={active}
        items={items}
        onValueChange={setTab}
        className="wt-detail-tabs"
      />
      {items.map((item) => (
        <section
          key={item.value}
          role="tabpanel"
          id={`${id}-${item.value}-panel`}
          aria-labelledby={`${id}-${item.value}-tab`}
          hidden={active !== item.value}
          className="wt-detail-panel"
        >
          {item.value === "tags" ? (
            <>
              {hasOffer && active === "tags" && <VehicleOffer key={unit.id} unit={unit} />}
              <VehicleTags
                showHeading={hasOffer}
                key={unit.id}
                vehicleId={unit.id}
                onResolved={onTagsResolved}
              />
            </>
          ) : (
            active === item.value &&
            (!ready ? (
              <output className="wt-detail-pending">{t("正在读取载具标签…")}</output>
            ) : ["performance", "statistics"].includes(item.value) ? (
              <>
                <VehiclePerformance
                  key={unit.id}
                  unit={unit}
                  category={category}
                  view={item.value === "statistics" ? "table" : "chart"}
                  comparisonMode={performanceMode}
                  onModeChange={setPerformanceMode}
                />
                {item.value === "statistics" && category === "ground" && (
                  <VehicleGroundCombat key={unit.id} unit={unit} />
                )}
              </>
            ) : item.value === "equipment" ? (
              <VehicleEquipment unit={unit} category={category} modifications={modifications} />
            ) : item.value === "loadouts" ? (
              <VehicleLoadouts unit={unit} />
            ) : item.value === "recommendations" ? (
              <LoadoutRecommendations key={unit.id} unit={unit} country={country} />
            ) : item.value === "information" ? (
              <VehicleWikiFacts unit={unit} />
            ) : (
              <section className="wt-detail-route" aria-labelledby="wt-detail-route-title">
                <div className="wt-detail-section-heading">
                  <h3 id="wt-detail-route-title">{t("必要前置路线")}</h3>
                  <span>
                    {Math.max(0, path.length - 1)}
                    {t("辆前置")}
                  </span>
                </div>
                <ol className="wt-detail-route-list">
                  {path.map((previous) => (
                    <li key={previous.id}>
                      <VehicleTile
                        unit={previous}
                        catalog={catalog}
                        mode={mode}
                        selected={previous.id === unit.id}
                        onSelect={() => onSelect(previous.id)}
                      />
                    </li>
                  ))}
                </ol>
              </section>
            ))
          )}
        </section>
      ))}
    </article>
  );
}
