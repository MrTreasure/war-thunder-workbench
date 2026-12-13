import redTicketIcon from "./assets/red-ticket.svg?url";
import "./query-points.css";

export function RedTicketAmount({
  value,
  className = "",
  showIcon = false,
}: {
  value: number | string;
  className?: string;
  showIcon?: boolean;
}) {
  return (
    <span className={`wt-red-ticket-amount ${className}`}>
      {typeof value === "number" ? value.toLocaleString("zh-CN") : value}
      {(showIcon || typeof value === "number" || /\d/u.test(value)) && <img src={redTicketIcon} alt={showIcon ? "" : "红票"} />}
    </span>
  );
}

export function QueryPointsBalance({ value }: { value: string }) {
  return (
    <span className="wt-query-points-balance">
      <span>可用红票</span>
      <strong className="wt-query-points-value">
        <RedTicketAmount value={value} showIcon />
      </strong>
    </span>
  );
}
