import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { statsGoldenEaglesIcon } from "./player-stats-api";
import "./query-points.css";

export function QueryPointsBalance({ value }: { value: string }) {
  useLocale();
  return (
    <span className="wt-query-points-balance">
      <span>{t("可用查询点")}</span>
      <span className="wt-query-points-value">
        <img src={statsGoldenEaglesIcon} alt="" aria-hidden="true" />
        <strong>{t(value)}</strong>
      </span>
    </span>
  );
}
