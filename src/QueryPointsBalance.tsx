import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import redTicketIcon from "./assets/red-ticket.svg?url";
import "./query-points.css";

export function RedTicketAmount({
  value,
  className = "",
}: {
  value: number | string;
  className?: string;
}) {
  useLocale();
  return (
    <span className={`wt-red-ticket-amount ${className}`}>
      {typeof value === "number" ? value.toLocaleString("zh-CN") : value}
      {(typeof value === "number" || /\d/u.test(value)) && (
        <img src={redTicketIcon} alt={t("红票")} />
      )}
    </span>
  );
}

export function QueryPointsBalance({ value }: { value: string }) {
  useLocale();
  return (
    <span className="wt-query-points-balance">
      <span>{t("可用红票")}</span>
      <strong className="wt-query-points-value">
        <RedTicketAmount value={value} />
      </strong>
    </span>
  );
}
