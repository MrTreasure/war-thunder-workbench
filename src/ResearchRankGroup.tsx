import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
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
  useLocale();
  const headingId = useId();
  return (
    <section className="wt-research-rank-group" aria-labelledby={headingId}>
      <h4 id={headingId} className="wt-research-rank-heading">
        <span>{rank === "等级待核验" ? t(rank) : t("{0} 级", [rank])}</span>
        <span className="wt-research-rank-points">
          <span>{t("待研发")}</span>
          <strong>
            {rp === null ? t("待核验") : <ResearchPoints>{format(rp)}</ResearchPoints>}
          </strong>
        </span>
        <span>
          {count} {t("辆")}
        </span>
      </h4>
      <div className="wt-research-rank-grid">{children}</div>
    </section>
  );
}
