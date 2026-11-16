import { useEffect, useMemo, useState } from "react";
import { GameSelect } from "./components/GameSelect";
import { GameTabs } from "./components/GameTabs";
import { GameTip } from "./components/GameTip";
import { VehicleTile } from "./VehicleTile";
import { useVehicleFacts } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import {
  statsCategoryNames,
  statsNumber,
  statsRatio,
  type PlayerProfile,
} from "./player-stats-api";
import { heatLevel, playerBRAnalysis } from "./player-br-analysis";
import bootstrap from "./generated/bootstrap.json";
import type { Mode } from "./models";
import "./player-data-analysis.css";

export function PlayerDataAnalysis({ profile, mode }: { profile: PlayerProfile; mode: string }) {
  const [metric, setMetric] = useState<"winRate" | "kd">("winRate");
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
  const analysis = useMemo(
    () =>
      playerBRAnalysis(
        profile.vehicles.map((vehicle) => {
          const unit = facts.get(vehicle.id);
          return {
            vehicle: { ...vehicle, category: unit?.category ?? vehicle.category },
            country: Object.hasOwn(
              bootstrap.countries,
              statsCountryId(unit?.country ?? vehicle.country),
            )
              ? statsCountryId(unit?.country ?? vehicle.country)
              : "",
            br: unit?.br?.[mode as Mode] ?? null,
          };
        }),
        mode,
        category,
      ),
    [profile.vehicles, facts, mode, category],
  );
  const rows = Object.keys(bootstrap.countries).filter((id) =>
    analysis.cells.some((c) => c.country === id),
  );
  const cells = new Map(analysis.cells.map((c) => [`${c.country}:${c.br}`, c]));
  const label = metric === "winRate" ? "胜率" : "综合 K/D";
  const show = (value: number | "∞" | null) =>
    metric === "winRate"
      ? value == null
        ? "—"
        : `${Number(value).toFixed(1)}%`
      : statsRatio(value);
  return (
    <section className="wt-record-panel wt-br-analysis">
      <header className="wt-analysis-toolbar">
        <h2>BR 表现热力图</h2>
        <GameTabs
          panelId="player-br-analysis-panel"
          id="analysis-metric"
          label="分析指标"
          value={metric}
          items={[
            { value: "winRate", label: "胜率" },
            { value: "kd", label: "综合 K/D" },
          ]}
          onValueChange={(value) => setMetric(value as "winRate" | "kd")}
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
        <p className="wt-record-fine">
          按当前基础 BR 分组；胜率与 K/D 均按载具累计计数汇总。悬停或点击色块查看载具。
        </p>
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
                <caption className="sr-only">国家与 BR 对应的{label}，色块可展开载具清单</caption>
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
                        const cell = cells.get(`${country}:${br}`);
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
                            aria-label={`${statsCountryLabel(country)} BR ${br.toFixed(1)} ${label} ${show(value)}`}
                            data-level={heatLevel(value, metric) ?? "unknown"}
                          >
                            <GameTip
                              className="wt-heat-cell"
                              label={`${statsCountryLabel(country)} · BR ${br.toFixed(1)} · ${label}`}
                              triggerLabel={`${statsCountryLabel(country)} BR ${br.toFixed(1)} ${label} ${show(value)}，${cell.vehicles.length} 辆载具`}
                              icon={
                                <span>
                                  <strong>{show(value)}</strong>
                                  <small>{cell.vehicles.length} 辆</small>
                                </span>
                              }
                            >
                              <p>
                                {label} {show(value)} · {statsNumber(cell.battles)} 场载具记录
                              </p>
                              <p>
                                {metric === "winRate" ? cell.winVehicles : cell.kdVehicles} /{" "}
                                {cell.vehicles.length} 辆计数完整
                              </p>
                              <div className="wt-heat-vehicles">
                                {cell.vehicles.map((v) => (
                                  <div key={v.id}>
                                    <VehicleTile
                                      unit={v}
                                      mode={mode as Mode}
                                      country={country}
                                      countryLabel={statsCountryLabel(country)}
                                      showAcquisition={false}
                                      showPackPrice={false}
                                      href={`https://wiki.warthunder.com/unit/${encodeURIComponent(v.id)}`}
                                    />
                                    <span>
                                      {statsNumber(v.battles)} 场 ·{" "}
                                      {v.winRate == null ? "—" : `${v.winRate.toFixed(1)}%`} · K/D{" "}
                                      {statsRatio(v.kd)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </GameTip>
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
                <i key={i} data-level={i} />
              ))}
              <span>{metric === "winRate" ? "0% → 100%" : "0 → 3+"}</span>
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
          同场使用多辆载具会分别计数；此图不代表单场房间 BR。缺失计数不按零处理。
        </p>
      </div>
    </section>
  );
}
