import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { priceDisplayNote } from "./price-display-note";
import type { Vehicle } from "./models";
import type { StoreProduct } from "./store-catalog";

export function cnyPrice(cents: number) {
  const value = BigInt(cents);
  const fraction = value % 100n;
  return `${(value / 100n).toLocaleString("zh-CN")}${fraction ? `.${fraction.toString().padStart(2, "0")}` : ""}`;
}
export function packPriceLabel(unit: Vehicle) {
  const price = unit.packPrice;
  return price?.status === "priced" && price.amountCents !== null
    ? `礼包 ${cnyPrice(price.amountCents)}`
    : t("礼包 · 暂无报价");
}
export function PackPriceDetails({ unit, product }: { unit: Vehicle; product?: StoreProduct }) {
 useLocale();
  if (unit.kind !== "pack") return null;
  const price = product
    ? product.status === "listed"
      ? product
      : undefined
    : unit.packPrice?.status === "priced"
      ? unit.packPrice
      : undefined;
  const amount = price?.amountCents ?? null;
  const regular = price?.regularAmountCents ?? null;
  const checkedAt = product?.checkedAt ?? unit.packPrice?.checkedAt;
  return (
    <section className="pack-price-details" aria-label={t("礼包价格")}>
      <div className="pack-price-heading">
        <span>{t("整包价格")}</span>
        <strong>{amount === null ? t("暂无报价") : "¥" + cnyPrice(amount)}</strong>
        {amount !== null && regular !== null && regular > amount && (
          <del aria-label={`原价 ${cnyPrice(regular)}`}>¥{cnyPrice(regular)}</del>
        )}
      </div>
      {product?.status === "not_listed" && <p>当前商城未上架</p>}
      {price?.title && <p>{priceDisplayNote(price.title)}</p>}
      {product?.status === "listed" && product.content.length > 0 && (
        <>
          <h4>{t("礼包内容")}</h4>
          <ul aria-label={t("礼包内容")}>
            {product.content.map((item, index) => (
              <li key={index}>
                {item.kind === "item"
                  ? item.text
                  : item.kind === "premiumDays"
                    ? `高级账号 ${item.amount} 天`
                    : `${item.amount.toLocaleString("zh-CN")} ${item.kind === "goldenEagles" ? t("金鹰") : t("银狮")}`}
              </li>
            ))}
          </ul>
        </>
      )}
      {checkedAt && <small>{t("价格核对于")}{checkedAt.slice(0, 10)}</small>}
    </section>
  );
}
