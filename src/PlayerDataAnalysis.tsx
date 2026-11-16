import { t, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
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
import { battleRating } from "./battle-rating";
import bootstrap from "./generated/bootstrap.json";
import type { Mode } from "./models";
import "./player-data-analysis.css";

export function PlayerDataAnalysis({ profile, mode }: { profile: PlayerProfile; mode: string }) {
  useLocale();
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
          br: battleRating(unit?.br?.[mode as Mode]),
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
  const labels = { winRate: t("胜率"), kd: t("综合 K/D"), kills: t("击杀数"), deaths: t("死亡数") };
  const label = labels[metric];
  const maximum = Math.max(
    0,
    ...analysis.cells.map((c) => (typeof c[metric] === "number" ? (c[metric] as number) : 0)),
  );
  const selected = cells.get(selectedCell);
  const intervalLabel = (start: number) => `${start.toFixed(1)}–${(start + 0.7).toFixed(1)}`;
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
          <h2>{t("BR 表现热力图")}</h2>
          <GameTabs
            panelId="player-br-analysis-panel"
            id="analysis-metric"
            label={t("分析指标")}
            value={metric}
            items={Object.entries(labels).map(([value, label]) => ({
              value: value as BRMetric,
              label,
            }))}
            onValueChange={setMetric}
          />
          <GameSelect aria-label={t("分析军种")} value={category} onValueChange={setCategory}>
            <option value="all">{t("全部军种")}</option>
            {Object.entries(statsCategoryNames).map(([id, name]) => (
              <option key={id} value={id}>
                {localize(name)}
              </option>
            ))}
          </GameSelect>
        </header>
        <div
          id="player-br-analysis-panel"
          role="tabpanel"
          aria-labelledby={`analysis-metric-${metric}-tab`}
        >
          <p className="wt-record-fine">
            {t("按当前模式的载具分房 BR 区间汇总；点击色块查看区间内全部载具。")}
          </p>
          {loading && <output>{t("正在匹配载具 BR…")}</output>}
          {failed && (
            <p className="wt-record-error">
              {t("部分国家资料暂未载入。")}
              <button className="wt-record-link" onClick={() => setAttempt((n) => n + 1)}>
                {t("重试")}
              </button>
            </p>
          )}
          {!!analysis.cells.length && (
            <>
              <section className="wt-heat-scroll" aria-label={t("{0}热力图，可横向滚动", [label])}>
                <table className="wt-heat-table">
                  <caption className="sr-only">
                    {t("国家与分房 BR 区间对应的")}
                    {localize(label)}
                    {t("，点击色块打开载具明细")}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("国家 / 分房 BR 区间")}</th>
                      {analysis.brs.map((br) => (
                        <th scope="col" key={br}>
                          {intervalLabel(br)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((country) => (
                      <tr key={country}>
                        <th scope="row">{localize(statsCountryLabel(country))}</th>
                        {analysis.brs.map((br) => {
                          const key = `${country}:${br}`,
                            cell = cells.get(key);
                          if (!cell)
                            return (
                              <td key={br} className="wt-heat-absent" aria-label={t("无记录")}>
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
                                aria-label={t("{0} BR {1} {2} {3}，查看 {4} 辆载具", [
                                  localize(statsCountryLabel(country)),
                                  intervalLabel(br),
                                  label,
                                  show(value),
                                  cell.vehicles.length,
                                ])}
                                onClick={() => setSelectedCell(key)}
                              >
                                <span>
                                  <strong>{show(value)}</strong>
                                  <small>
                                    {cell.vehicles.length}
                                    {t("辆")}
                                  </small>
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
                <span>{localize(label)}</span>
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
                <small>{t("— 计数不完整")}</small>
              </div>
            </>
          )}
          {!loading && !analysis.cells.length && (
            <p className="wt-record-empty">{t("此模式和军种暂无可匹配的载具战绩。")}</p>
          )}
          {!loading && analysis.unmatched > 0 && (
            <p className="wt-record-fine">
              {t("{0} 辆暂缺 BR，未计入热力图。", [analysis.unmatched])}
            </p>
          )}
          <p className="wt-record-fine">
            {t(
              "胜率与 K/D 按完整计数汇总，击杀与死亡显示累计数量；同场多辆载具会分别计数，缺失不按零处理。",
            )}
          </p>
        </div>
        {selected && (
          <PlayerAnalysisVehicles
            key={`${mode}:${selectedCell}`}
            title={`${localize(statsCountryLabel(selected.country))} · BR ${intervalLabel(selected.br)}`}
            vehicles={selected.vehicles}
            mode={mode}
            summary={selected}
            close={() => setSelectedCell("")}
          />
        )}
      </section>
    </div>
  );
}
