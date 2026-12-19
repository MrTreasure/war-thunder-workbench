import {t} from "../i18n/core";
import "./favorite-count.css";

export function FavoriteCount({ count }: { count?: number }) {
  if (count == null || !Number.isSafeInteger(count) || count < 0) return null;
  return (
    <span className="wt-favorite-count">
      <span aria-hidden="true">★</span> {t("收藏")} {count.toLocaleString("zh-CN")}
    </span>
  );
}
