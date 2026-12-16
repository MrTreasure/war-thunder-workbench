import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useState, useRef, useEffect } from "react";
import type { Vehicle } from "./models";
import { Modal } from "./Modal";
import { useStoreCatalog, type GalleryImage } from "./store-catalog";
import { STATIC_ASSET_BASE } from "./static-asset-url";
import { PackPriceDetails } from "./PackPrice";
import { MarketPriceDetails } from "./MarketPrice";
import { goldenEagleQuote } from "./vehicle-golden-eagles";
import "./vehicle-store-images.css";

function Gallery({ images, label }: { images: GalleryImage[]; label: string }) {
 useLocale();
  const [index, setIndex] = useState(0);
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const slides = images.filter((i) => !failed.includes(i.path));
  const count = slides.length;
  const current = Math.min(index, count - 1);
  const path = slides[current]?.path;
  useEffect(() => {
    const rail = strip.current;
    const thumb = rail?.children[current] as HTMLElement | undefined;
    if (rail && thumb)
      rail.scrollLeft = thumb.offsetLeft - (rail.clientWidth - thumb.offsetWidth) / 2;
  }, [current, count]);
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = gallery.current;
    if (!el || count < 2) return;
    const navigate = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      const next = (current + (e.key === "ArrowLeft" ? -1 : 1) + count) % count;
      setIndex(next);
      if (strip.current?.contains(document.activeElement))
        (strip.current.children[next] as HTMLButtonElement)?.focus({ preventScroll: true });
    };
    el.addEventListener("keydown", navigate);
    return () => el.removeEventListener("keydown", navigate);
  }, [count, current]);
  if (!path) return null;
  const url = STATIC_ASSET_BASE + "/" + path;
  const move = (step: number) => setIndex((current + step + count) % count);
  const controls = count > 1 && (
    <>
      <button
        type="button"
        aria-label={t("上一张")}
        className="wt-gallery-prev"
        onClick={() => move(-1)}
      >
        ‹
      </button>
      <button type="button" aria-label={t("下一张")} className="wt-gallery-next" onClick={() => move(1)}>
        ›
      </button>
    </>
  );
  return (
    <div className="wt-offer-gallery" ref={gallery}>
      <div className="wt-gallery-stage">
        <button
          type="button"
          className="wt-gallery-zoom"
          aria-label={t("放大查看图片")}
          onClick={() => setLarge(true)}
        >
          <img
            key={path}
            src={url}
            alt={label + " " + (current + 1)}
            onError={() => setFailed((old) => [...old, path])}
          />
        </button>
        {controls}
        <span aria-live="polite">
          {label}　{current + 1} / {count}
        </span>
      </div>
      {count > 1 && (
        <div className="wt-gallery-strip" ref={strip}>
          {slides.map((image, i) => (
            <button
              type="button"
              key={image.path}
              aria-label={"查看第 " + (i + 1) + " 张"}
              aria-pressed={current === i}
              onClick={() => setIndex(i)}
            >
              <img alt="" loading="lazy" src={STATIC_ASSET_BASE + "/" + image.path} />
            </button>
          ))}
        </div>
      )}
      {large && (
        <Modal
          title={label + "　" + (current + 1) + " / " + count}
          className="wt-gallery-modal"
          close={() => setLarge(false)}
          headerActions={
            <a href={url} target="_blank" rel="noreferrer">{t("打开原图 ↗")}</a>
          }
        >
          <div className="wt-gallery-stage">
            <img src={url} alt={label + " " + (current + 1)} />
            {controls}
          </div>
        </Modal>
      )}
    </div>
  );
}
export function VehicleOffer({ unit }: { unit: Vehicle }) {
 useLocale();
  const geQuote = goldenEagleQuote(unit);
  const catalog = useStoreCatalog(true);
  const entry = catalog?.vehicles[unit.id];
  const pack = unit.kind === "pack";
  const productId =
    entry?.productId ??
    unit.packPrice?.productId ??
    (unit.store && URL.canParse(unit.store) ? new URL(unit.store).searchParams.get("id") : null);
  const product = pack && productId ? catalog?.products[productId] : undefined;
  const media = product?.media;
  const images = pack
    ? [...(media?.slides ?? []), ...(media?.attachments ?? [])]
    : (entry?.wallpapers ?? []);
  const unique = [...new Map(images.map((i) => [i.path, i])).values()];
  return (
    <section className="wt-offer" aria-label="载具获取说明与图集">
      <Gallery images={unique} label={pack ? t("礼包图集") : t("官方壁纸")} />
      <div className="wt-offer-info">
        <h3>{pack ? t("官方礼包") : t("金鹰载具")}</h3>
        <PackPriceDetails unit={unit} product={product?.details} />
        {unit.kind === "gold" && (
          <div className="wt-vehicle-price-line">
            <span>
              {unit.gePrice?.priceBasis === "derived_from_explicit_discount"
                ? t("金鹰常规参考价")
                : geQuote.sale
                  ? t("当前金鹰活动价")
                  : t("金鹰原价")}
            </span>
            <strong>
              {geQuote.amount === null
                ? t("暂无报价")
                : `${geQuote.amount.toLocaleString("zh-CN")} GE`}
            </strong>
          </div>
        )}
        {unit.acquisition?.reason && <p>{unit.acquisition.reason}</p>}
        {unit.gePrice && (
          <p className="wt-vehicle-facts-source">
            <a href={unit.gePrice.source} target="_blank" rel="noreferrer">
              {geQuote.sale ? t("当前活动价") : t("历史活动价")}{" "}
              {unit.gePrice.historicalSaleGe.toLocaleString("zh-CN")} {t("GE · 优惠")}{" "}
              {unit.gePrice.promotionPercent}%
            </a>
            {unit.gePrice.priceBasis === "derived_from_explicit_discount" &&
              t("；常规参考价依据同一官方公告的活动价与明确折扣推算，不是官方直接标价。")}
          </p>
        )}
        {unit.gePrice?.saleEndsAt && (
          <p className="wt-vehicle-facts-source">
            常规价 {unit.gePrice.regularGe.toLocaleString("zh-CN")} GE · 活动截止{" "}
            {new Date(unit.gePrice.saleEndsAt).toLocaleString("zh-CN", {
              timeZone: "Asia/Shanghai",
            })}
            （北京时间）· 核对 {unit.gePrice.checkedAt.slice(0, 10)}
          </p>
        )}
        {unit.acquisition?.availabilityLabel && (
          <p className="wt-vehicle-facts-source" title={unit.acquisition.availabilityReason}>
            {unit.acquisition.availabilityLabel}
            {unit.acquisition.availabilityReason ? ` · ${unit.acquisition.availabilityReason}` : ""}
          </p>
        )}

        <MarketPriceDetails unit={unit} />
      </div>
    </section>
  );
}
