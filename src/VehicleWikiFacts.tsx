import type { Vehicle, WikiVehicleDetails } from "./models";
import { PackPriceDetails } from "./PackPrice";
import { MarketPriceDetails } from "./MarketPrice";
import { rpText } from "./TreeCanvas";
import { ResearchPoints } from "./ResearchPoints";
import { compactResearchPoints } from "./research-number-format";
import { STATIC_ASSET_BASE } from "./static-asset-url";
import { useStoreCatalog, type GalleryImage } from "./store-catalog";
import "./vehicle-wiki-facts.css";
import "./vehicle-store-images.css";

const modeLabels = { ab: "街机 AB", rb: "历史 RB", sb: "全真 SB" };
const percent = (value: number | undefined) =>
  value === undefined ? "—" : `${value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}%`;
type RewardPercent = NonNullable<WikiVehicleDetails["rewards"]>["rp"];
function Reward({ value, mode }: { value: RewardPercent | undefined; mode: "ab" | "rb" | "sb" }) {
  return (
    <span
      title={
        value && value.factor !== 1 && value.basePercent[mode] !== undefined
          ? `Wiki 显示：${value.factor} × ${value.basePercent[mode]}%`
          : undefined
      }
    >
      {percent(value?.percent[mode])}
    </span>
  );
}
function StoreImages({ images, label }: { images?: GalleryImage[]; label: string }) {
  if (!images?.length) return null;
  return (
    <ul className="wt-store-images" aria-label={label}>
      {images.map(({ path }, index) => {
        const url = `${STATIC_ASSET_BASE}/${path}`;
        return (
          <li key={path}>
            <a href={url} target="_blank" rel="noreferrer">
              <img src={url} alt={`${label} ${index + 1}`} loading="lazy" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
export function VehicleWikiFacts({ unit }: { unit: Vehicle }) {
  const details = unit.wikiDetails,
    rewards = details?.rewards;
  const datamine = unit.datamineRewards;
  const purchase = details?.purchase;
  const catalog = useStoreCatalog(unit.kind === "pack" || unit.kind === "gold");
  const entry = catalog?.vehicles[unit.id];
  const productId = unit.kind === "pack" ? (entry?.productId ?? unit.packPrice?.productId) : null;
  const product = productId ? catalog?.products[productId] : undefined;
  return (
    <div className="wt-vehicle-wiki">
      <section aria-labelledby="wt-vehicle-purchase-title">
        <h3 id="wt-vehicle-purchase-title">获取与价格</h3>
        {(unit.side === "research" || unit.kind === "squadron") && (
          <div className="wt-vehicle-price-line">
            <span>{unit.kind === "squadron" ? "联队研发点" : "载具研发点"}</span>
            <strong>
              {unit.rp ? (
                <ResearchPoints>{compactResearchPoints(unit.rp)}</ResearchPoints>
              ) : (
                rpText(unit)
              )}
            </strong>
          </div>
        )}
        {unit.kind === "gold" && (
          <div className="wt-vehicle-price-line">
            <span>
              {unit.gePrice?.priceBasis === "derived_from_explicit_discount"
                ? "金鹰常规参考价"
                : "金鹰原价"}
            </span>
            <strong>
              {unit.price === null ? "暂无报价" : `${unit.price.toLocaleString("zh-CN")} GE`}
            </strong>
          </div>
        )}
        {unit.gePrice && (
          <p className="wt-vehicle-facts-source">
            <a href={unit.gePrice.source} target="_blank" rel="noreferrer">
              历史活动价 {unit.gePrice.historicalSaleGe.toLocaleString("zh-CN")} GE · 优惠{" "}
              {unit.gePrice.promotionPercent}%
            </a>
            {unit.gePrice.priceBasis === "derived_from_explicit_discount" &&
              "；常规参考价依据同一官方公告的活动价与明确折扣推算，不是官方直接标价。"}
          </p>
        )}
        {unit.acquisition?.availabilityLabel && (
          <p className="wt-vehicle-facts-source" title={unit.acquisition.availabilityReason}>
            {unit.acquisition.availabilityLabel}
            {unit.acquisition.availabilityReason ? ` · ${unit.acquisition.availabilityReason}` : ""}
          </p>
        )}
        {purchase?.currency === "SL" && (
          <div className="wt-vehicle-price-line">
            <span>银狮购车价</span>
            <strong>
              {purchase.amount === 0 ? "免费" : `${purchase.amount.toLocaleString("zh-CN")} SL`}
            </strong>
          </div>
        )}
        <PackPriceDetails unit={unit} product={product?.details} />
        <MarketPriceDetails unit={unit} />
        {purchase && (
          <small className="wt-vehicle-facts-source">
            购车价核对：{purchase.checkedAt.slice(0, 10)}
          </small>
        )}
        {unit.rpCheckedAt && (unit.side === "research" || unit.kind === "squadron") && (
          <small className="wt-vehicle-facts-source">
            研发点核对：{unit.rpCheckedAt.slice(0, 10)}
          </small>
        )}
        {unit.side !== "research" && !["gold", "pack", "squadron"].includes(unit.kind) && (
          <p className="wt-vehicle-facts-note">
            通过对应活动、市场或其他获取渠道获得，具体可用状态以游戏和官方页面为准。
          </p>
        )}
      </section>
      <StoreImages
        images={unit.kind === "gold" ? entry?.wallpapers : product?.media?.slides}
        label={unit.kind === "gold" ? "官方壁纸" : "官方图集"}
      />
      <StoreImages images={product?.media?.attachments} label="礼包附图" />
      <section aria-labelledby="wt-vehicle-rewards-title">
        <h3 id="wt-vehicle-rewards-title">收益倍率</h3>
        {datamine ? (
          <>
            <table className="wt-vehicle-reward-table">
              <thead>
                <tr>
                  <th scope="col">模式</th>
                  <th scope="col">研发点</th>
                  <th scope="col">银狮</th>
                </tr>
              </thead>
              <tbody>
                {(["ab", "rb", "sb"] as const).map((mode) => (
                  <tr key={mode}>
                    <th scope="row">{modeLabels[mode]}</th>
                    <td
                      title={
                        datamine.rp
                          ? `基础系数 ${datamine.rp.raw} × 载具固有加成 ${datamine.rp.factor}`
                          : undefined
                      }
                    >
                      {percent(datamine.rp?.percent)}
                    </td>
                    <td
                      title={
                        datamine.sl?.[mode]
                          ? `原始系数 ${datamine.sl[mode].raw}，按客户端显示规则取整`
                          : undefined
                      }
                    >
                      {percent(datamine.sl?.[mode]?.percent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {datamine.status === "not_present" && (
              <p className="wt-vehicle-facts-note">此版本解包未找到该载具的收益配置，数值未知。</p>
            )}
            <small className="wt-vehicle-facts-source">
              <a href={datamine.source} target="_blank" rel="noreferrer">
                客户端解包资料 · {datamine.version}
              </a>
              {" · "}
              {datamine.checkedAt.slice(0, 10)}
            </small>
            {datamine.premium && (
              <p className="wt-vehicle-facts-note">已包含金币载具的固有收益加成。</p>
            )}
          </>
        ) : rewards ? (
          <>
            <table className="wt-vehicle-reward-table">
              <thead>
                <tr>
                  <th scope="col">模式</th>
                  <th scope="col">研发点</th>
                  <th scope="col">银狮</th>
                </tr>
              </thead>
              <tbody>
                {(["ab", "rb", "sb"] as const).map((mode) => (
                  <tr key={mode}>
                    <th scope="row">{modeLabels[mode]}</th>
                    <td>
                      <Reward value={rewards.rp} mode={mode} />
                    </td>
                    <td>
                      <Reward value={rewards.sl} mode={mode} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small className="wt-vehicle-facts-source">
              Wiki 载具资料 · {rewards.checkedAt.slice(0, 10)}
            </small>
          </>
        ) : (
          <p className="wt-vehicle-facts-note">
            {details?.rewardStatus?.state === "not_listed"
              ? "官方页面暂未列出该载具的收益倍率。"
              : "尚未采集到该载具的收益倍率。"}
          </p>
        )}
        <p className="wt-vehicle-facts-note">
          {datamine
            ? "按客户端规则展示载具收益百分比，不包含高级账号、额外购买的护符、增益卡及活动加成；非单局最终收益。"
            : "展示载具资料中的获取百分比，非单局最终收益；账号和活动加成以实际结算为准。"}
        </p>
      </section>
    </div>
  );
}
