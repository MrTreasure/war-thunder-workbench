import { t, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useState } from "react";
import { Modal } from "./Modal";
import { VehicleTile } from "./VehicleTile";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import { statsNumber, statsRatio, statsModeNames, type PlayerVehicle } from "./player-stats-api";
import { vehicleAnalysisValue, type BRCell } from "./player-br-analysis";
import type { Mode } from "./models";

export function PlayerAnalysisVehicles({
  title,
  vehicles,
  mode,
  summary,
  close,
}: {
  title: string;
  vehicles: PlayerVehicle[];
  mode: string;
  summary?: BRCell;
  close: () => void;
}) {
  useLocale();
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(vehicles.length / 12)),
    current = Math.min(page, pages);
  return (
    <Modal
      title={title}
      subtitle={t("{0} · {1} 辆载具{2}", [
        localize(statsModeNames[mode] || mode),
        vehicles.length,
        summary ? t(" · {0} 场载具记录", [statsNumber(summary.battles)]) : "",
      ])}
      close={close}
      className="wt-analysis-vehicles-dialog"
    >
      <div className="wt-analysis-dialog-body">
        {summary && (
          <dl className="wt-analysis-totals">
            {[
              [
                t("胜率"),
                summary.winRate == null ? "—" : `${summary.winRate.toFixed(1)}%`,
                summary.winVehicles,
              ],
              [t("综合 K/D"), statsRatio(summary.kd), summary.kdVehicles],
              [t("击杀数"), statsNumber(summary.kills), summary.killsVehicles],
              [t("死亡数"), statsNumber(summary.deaths), summary.deathsVehicles],
            ].map(([label, value, coverage]) => (
              <div key={label}>
                <dt>
                  {localize(label)}
                  {Number(coverage) < vehicles.length && Number(coverage) > 0 ? t("（已知）") : ""}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="wt-analysis-roster">
          {vehicles.slice((current - 1) * 12, current * 12).map((v) => {
            const win = vehicleAnalysisValue(v, "winRate");
            return (
              <article key={v.id} className="wt-analysis-row">
                <div className="wt-analysis-row-media">
                  <VehicleTile
                    unit={v}
                    mode={mode as Mode}
                    country={statsCountryId(v.country)}
                    countryLabel={localize(statsCountryLabel(v.country ?? ""))}
                    showAcquisition={false}
                    showPackPrice={false}
                    href={`https://wiki.warthunder.com/unit/${encodeURIComponent(v.id)}`}
                  />
                </div>
                <dl className="wt-analysis-row-metrics">
                  {[
                    [t("场次"), statsNumber(v.battles)],
                    [t("胜率"), win == null ? "—" : `${Number(win).toFixed(1)}%`],
                    ["K/D", statsRatio(vehicleAnalysisValue(v, "kd"))],
                    [t("击杀"), statsNumber(v.partialKills ? null : v.knownKills)],
                    [t("死亡"), statsNumber(v.deaths)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{localize(label)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            );
          })}
        </div>
        {pages > 1 && (
          <nav className="wt-analysis-pages" aria-label={t("分析载具分页")}>
            <button disabled={current === 1} onClick={() => setPage(current - 1)}>
              {t("上一页")}
            </button>
            <span>
              {current} / {pages}
            </span>
            <button disabled={current === pages} onClick={() => setPage(current + 1)}>
              {t("下一页")}
            </button>
          </nav>
        )}
      </div>
    </Modal>
  );
}
