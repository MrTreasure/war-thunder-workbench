import { statsGoldenEaglesIcon } from "./player-stats-api";
import "./query-points.css";

export function QueryPointsBalance({ value }: { value: string }) {
  return <span className="wt-query-points-balance"><span>可用查询点</span><span className="wt-query-points-value"><img src={statsGoldenEaglesIcon} alt="" aria-hidden="true" /><strong>{value}</strong></span></span>;
}
