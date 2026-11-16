import { useEffect, useMemo, useState } from "react";
import { GameSelect } from "./components/GameSelect";
import { GameTabs } from "./components/GameTabs";
import { useVehicleFacts } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import {
  statsCategoryNames,
  statsNumber,
  statsRatio,
  type PlayerProfile,
} from "./player-stats-api";
import { heatLevel, playerBRAnalysis, type BRMetric } from "./player-br-analysis";
import { PlayerAnalysisVehicles } from "./PlayerAnalysisVehicles";
import { PlayerStrengths } from "./PlayerStrengths";
import bootstrap from "./generated/bootstrap.json";
import type { Mode } from "./models";
import "./player-data-analysis.css";

export function PlayerDataAnalysis({ profile, mode }: { profile: PlayerProfile; mode: string }) {
  const [metric, setMetric] = useState<BRMetric>("winRate");
  const [selectedCell, setSelectedCell] = useState("");
  const [category, setCategory] = useState("all");
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; failed: boolean } | null>(null);
  const facts = useVehicleFacts();
  const countries = [...new Set(profile.vehicles.map((v) => statsCountryId(v.country)))]
    .filter((id) => Object.hasOwn(bootstrap.countries, id))
    .sort()
    .join(",");
  const loadKey = `${countries}:${attempt}`;
  const loading = loaded?.key !== loadKey;
  const failed = !loading && loaded?.failed;
  useEffect(() => {
    let live = true;
    void Promise.allSettled(
      countries
        .split(",")
        .filter(Boolean)
        .map((id) => vehicleStore.ensure(id)),
    ).then((results) => {
      if (!live) return;
      setLoaded({ key: loadKey, failed: results.some((r) => r.status === "rejected") });
    });
    return () => {
      live = false;
    };
  }, [countries, loadKey]);
  const records = useMemo(
    () =>
      profile.vehicles.map((vehicle) => {
        const unit = facts.get(vehicle.id);
        const country = statsCountryId(unit?.country ?? vehicle.country);
        return {
          vehicle: { ...vehicle, country, category: unit?.category ?? vehicle.category },
          country: Object.hasOwn(bootstrap.countries, country) ? country : "",
          br: unit?.br?.[mode as Mode] ?? null,
        };
      }),
    [profile.vehicles, facts, mode],
  );
  const analysis = useMemo(
    () => playerBRAnalysis(records, mode, category),
    [records, mode, category],
  );
  const rows = Object.keys(bootstrap.countries).filter((id) =>
    analysis.cells.some((c) => c.country === id),
  );
  const cells = new Map(analysis.cells.map((c) => [`${c.country}:${c.br}`, c]));
  const labels = { winRate: "胜率", kd: "综合 K/D", kills: "击杀数", deaths: "死亡数" };
  const label = labels[metric];
  const maximum = Math.max(
    0,
    ...analysis.cells.map((c) => (typeof c[metric] === "number" ? (c[metric] as number) : 0)),
  );
  const selected = cells.get(selectedCell);
  const show = (value: number | "∞" | null) =>
    metric === "winRate"
      ? value == null
        ? "—"
        : `${Number(value).toFixed(1)}%`
      : metric === "kd"
        ? statsRatio(value)
        : statsNumber(typeof value === "number" ? value : null);
  return (
    <div className="wt-player-analysis">
      <section className="wt-record-panel wt-br-analysis">
        <header className="wt-analysis-toolbar">
          <h2>BR 表现热力图</h2>
          <GameTabs
            panelId="player-br-analysis-panel"
            id="analysis-metric"
            label="分析指标"
            value={metric}
            items={Object.entries(labels).map(([value, label]) => ({
              value: value as BRMetric,
              label,
            }))}
            onValueChange={setMetric}
          />
          <GameSelect aria-label="分析军种" value={category} onValueChange={setCategory}>
            <option value="all">全部军种</option>
            {Object.entries(statsCategoryNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </GameSelect>
        </header>
        <div
          id="player-br-analysis-panel"
          role="tabpanel"
          aria-labelledby={`analysis-metric-${metric}-tab`}
        >
          <p className="wt-record-fine">按当前基础 BR 分组；点击色块打开对应载具明细。</p>
          {loading && <output>正在匹配载具 BR…</output>}
          {failed && (
            <p className="wt-record-error">
              部分国家资料暂未载入。
              <button className="wt-record-link" onClick={() => setAttempt((n) => n + 1)}>
                重试
              </button>
            </p>
          )}
          {!!analysis.cells.length && (
            <>
              <section className="wt-heat-scroll" aria-label={`${label}热力图，可横向滚动`}>
                <table className="wt-heat-table">
                  <caption className="sr-only">
                    国家与 BR 对应的{label}，点击色块打开载具明细
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">国家 / BR</th>
                      {analysis.brs.map((br) => (
                        <th scope="col" key={br}>
                          {br.toFixed(1)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((country) => (
                      <tr key={country}>
                        <th scope="row">{statsCountryLabel(country)}</th>
                        {analysis.brs.map((br) => {
                          const key = `${country}:${br}`,
                            cell = cells.get(key);
                          if (!cell)
                            return (
                              <td key={br} className="wt-heat-absent" aria-label="无记录">
                                —
                              </td>
                            );
                          const value = cell[metric];
                          return (
                            <td
                              key={br}
                              aria-label={`${label} ${show(value)}`}
                              data-level={heatLevel(value, metric, maximum) ?? "unknown"}
                            >
                              <button
                                type="button"
                                className="wt-heat-cell"
                                aria-haspopup="dialog"
                                aria-label={`${statsCountryLabel(country)} BR ${br.toFixed(1)} ${label} ${show(value)}，查看 ${cell.vehicles.length} 辆载具`}
                                onClick={() => setSelectedCell(key)}
                              >
                                <span>
                                  <strong>{show(value)}</strong>
                                  <small>{cell.vehicles.length} 辆</small>
                                </span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <div className="wt-heat-legend">
                <span>{label}</span>
                {Array.from({ length: 7 }, (_, i) => (
                  <i key={i} data-level={metric === "deaths" ? 6 - i : i} />
                ))}
                <span>
                  {metric === "winRate"
                    ? "0% → 100%"
                    : metric === "kd"
                      ? "0 → 3+"
                      : `0 → ${statsNumber(maximum)}`}
                </span>
                <small>— 计数不完整</small>
              </div>
            </>
          )}
          {!loading && !analysis.cells.length && (
            <p className="wt-record-empty">此模式和军种暂无可匹配的载具战绩。</p>
          )}
          {!loading && analysis.unmatched > 0 && (
            <p className="wt-record-fine">{analysis.unmatched} 辆暂缺 BR，未计入热力图。</p>
          )}
          <p className="wt-record-fine">
            胜率与 K/D
            按完整计数汇总，击杀与死亡显示累计数量；同场多辆载具会分别计数，缺失不按零处理。
          </p>
        </div>
        {selected && (
          <PlayerAnalysisVehicles
            key={`${mode}:${selectedCell}`}
            title={`${statsCountryLabel(selected.country)} · BR ${selected.br.toFixed(1)}`}
            vehicles={selected.vehicles}
            mode={mode}
            summary={selected}
            close={() => setSelectedCell("")}
          />
        )}
      </section>
      <PlayerStrengths
        key={`${profile.uid}:${mode}:${category}`}
        records={records}
        mode={mode}
        category={category}
      />
    </div>
  );
}
