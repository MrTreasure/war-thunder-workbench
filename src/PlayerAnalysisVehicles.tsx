import { useState } from "react";
import { Modal } from "./Modal";
import { VehicleTile } from "./VehicleTile";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import { statsNumber, statsRatio, type PlayerVehicle } from "./player-stats-api";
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
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(vehicles.length / 24)),
    current = Math.min(page, pages);
  return (
    <Modal title={title} close={close} className="wt-analysis-vehicles-dialog">
      {summary && (
        <dl className="wt-analysis-summary">
          {[
            [
              "胜率",
              summary.winRate == null ? "—" : `${summary.winRate.toFixed(1)}%`,
              summary.winVehicles,
            ],
            ["综合 K/D", statsRatio(summary.kd), summary.kdVehicles],
            ["击杀数", statsNumber(summary.kills), summary.killsVehicles],
            ["死亡数", statsNumber(summary.deaths), summary.deathsVehicles],
          ].map(([label, value, coverage]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              <small>
                {coverage} / {vehicles.length} 辆计数完整
              </small>
            </div>
          ))}
        </dl>
      )}
      <div className="wt-analysis-vehicles-grid">
        {vehicles.slice((current - 1) * 24, current * 24).map((v) => {
          const win = vehicleAnalysisValue(v, "winRate");
          return (
            <article key={v.id}>
              <VehicleTile
                unit={v}
                mode={mode as Mode}
                country={statsCountryId(v.country)}
                countryLabel={statsCountryLabel(v.country ?? "")}
                showAcquisition={false}
                showPackPrice={false}
                href={`https://wiki.warthunder.com/unit/${encodeURIComponent(v.id)}`}
              />
              <dl className="wt-analysis-vehicle-values">
                {[
                  ["场次", statsNumber(v.battles)],
                  ["胜率", win == null ? "—" : `${Number(win).toFixed(1)}%`],
                  ["综合 K/D", statsRatio(vehicleAnalysisValue(v, "kd"))],
                  ["击杀数", statsNumber(v.partialKills ? null : v.knownKills)],
                  ["死亡数", statsNumber(v.deaths)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          );
        })}
      </div>
      {pages > 1 && (
        <nav className="wt-analysis-pages" aria-label="分析载具分页">
          <button disabled={current === 1} onClick={() => setPage(current - 1)}>
            上一页
          </button>
          <span>
            {current} / {pages} · {vehicles.length} 辆
          </span>
          <button disabled={current === pages} onClick={() => setPage(current + 1)}>
            下一页
          </button>
        </nav>
      )}
    </Modal>
  );
}
