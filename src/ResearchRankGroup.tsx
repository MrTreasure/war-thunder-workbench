import { useId, type ReactNode } from "react";
import { ResearchPoints } from "./ResearchPoints";
import { format } from "./quotes";

export function ResearchRankGroup({
  rank,
  count,
  rp,
  children,
}: {
  rank: string;
  count: number;
  rp: number | null;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="wt-research-rank-group" aria-labelledby={headingId}>
      <h4 id={headingId} className="wt-research-rank-heading">
        <span>{rank === "等级待核验" ? rank : `${rank} 级`}</span>
        <span className="wt-research-rank-points">
          <span>待研发</span>
          <strong>{rp === null ? "待核验" : <ResearchPoints>{format(rp)}</ResearchPoints>}</strong>
        </span>
        <span>{count} 辆</span>
      </h4>
      <div className="wt-research-rank-grid">{children}</div>
    </section>
  );
}
