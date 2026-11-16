import { useMemo, useState } from "react";
import { GameTabs } from "./components/GameTabs";
import { GameSelect } from "./components/GameSelect";
import { PlayerAnalysisVehicles } from "./PlayerAnalysisVehicles";
import { playerStrengths, vehicleAnalysisValue, type AnalysisVehicle } from "./player-br-analysis";
import { statsCountryLabel } from "./stats-country";
import { statsNumber, statsRatio } from "./player-stats-api";
import { vehicleDisplayName } from "./vehicle-display-name";

const bands = { main: "主力", weak: "待提升", other: "其他" };
export function PlayerStrengths({
  records,
  mode,
  category,
}: {
  records: AnalysisVehicle[];
  mode: string;
  category: string;
}) {
  const [metric, setMetric] = useState<"winRate" | "kd">("winRate"),
    [country, setCountry] = useState("all"),
    [minimum, setMinimum] = useState(50);
  const [selected, setSelected] = useState("");
  const [band, setBand] = useState("all"),
    [page, setPage] = useState(1);
  const result = useMemo(
    () => playerStrengths(records, mode, category, country, minimum, metric),
    [records, mode, category, country, minimum, metric],
  );
  const countries = [
    ...new Set(
      records
        .filter(
          (r) => r.vehicle.mode === mode && (category === "all" || r.vehicle.category === category),
        )
        .map((r) => r.country),
    ),
  ].filter(Boolean);
  const rows = result.points
    .filter((p) => band === "all" || p.band === band)
    .sort(
      (a, b) => b.vehicle.battles! - a.vehicle.battles! || a.vehicle.id.localeCompare(b.vehicle.id),
    );
  const pages = Math.max(1, Math.ceil(rows.length / 12)),
    current = Math.min(page, pages);
  const vehicle = result.points.find((p) => p.vehicle.id === selected)?.vehicle;
  const show = (v: number | "∞" | null) =>
    metric === "winRate" ? (v == null ? "—" : `${Number(v).toFixed(1)}%`) : statsRatio(v);
  const x = (n: number) => 64 + n * 690,
    y = (n: number) => 68 + n * 240;
  return (
    <section className="wt-record-panel wt-strengths">
      <header className="wt-analysis-toolbar">
        <h2>主力与短板</h2>
        <GameTabs
          id="strength-metric"
          panelId="player-strength-chart"
          label="主力分析指标"
          value={metric}
          items={[
            { value: "winRate", label: "胜率" },
            { value: "kd", label: "综合 K/D" },
          ]}
          onValueChange={(v) => {
            setMetric(v);
            setPage(1);
          }}
        />
        <GameSelect
          aria-label="主力分析国家"
          value={country}
          onValueChange={(v) => {
            setCountry(v);
            setPage(1);
          }}
        >
          <option value="all">全部国家</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {statsCountryLabel(c)}
            </option>
          ))}
        </GameSelect>
        <GameSelect
          aria-label="最低出战场次"
          value={minimum}
          onValueChange={(v) => {
            setMinimum(Number(v));
            setPage(1);
          }}
        >
          {[0, 10, 50, 100, 500].map((n) => (
            <option key={n} value={n}>
              至少 {n} 场
            </option>
          ))}
        </GameSelect>
      </header>
      <p className="wt-record-fine">
        横轴为出战场次，纵轴为{metric === "winRate" ? "胜率" : "综合 K/D"}。点击散点查看载具。
      </p>
      <div
        id="player-strength-chart"
        role="tabpanel"
        aria-labelledby={`strength-metric-${metric}-tab`}
      >
        {result.points.length > 0 ? (
          <>
            <div className="wt-strength-chart-scroll">
              <fieldset className="wt-strength-plot" aria-label="载具出战场次与表现散点图">
                <svg viewBox="0 0 800 360" aria-hidden="true">
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                    <g key={t}>
                      <line className="wt-strength-grid" x1="64" x2="754" y1={y(t)} y2={y(t)} />
                      <text x="54" y={y(t) + 4} textAnchor="end">
                        {metric === "winRate"
                          ? `${Math.round((1 - t) * 100)}%`
                          : ((1 - t) * result.yMaximum).toFixed(1)}
                      </text>
                      <text x={x(t)} y="330" textAnchor="middle">
                        {statsNumber(Math.round(t * result.maximumBattles))}
                      </text>
                    </g>
                  ))}
                  {metric === "kd" && result.points.some((p) => p.value === "∞") && (
                    <>
                      <line
                        className="wt-strength-infinity"
                        x1="64"
                        x2="754"
                        y1={y(-0.12)}
                        y2={y(-0.12)}
                      />
                      <text x="54" y={y(-0.12) + 4} textAnchor="end">
                        ∞
                      </text>
                    </>
                  )}
                  <line
                    className="wt-strength-reference"
                    x1={x(result.usageBoundary / result.maximumBattles)}
                    x2={x(result.usageBoundary / result.maximumBattles)}
                    y1="68"
                    y2="308"
                  />
                  {typeof result.reference === "number" && (
                    <line
                      className="wt-strength-reference"
                      x1="64"
                      x2="754"
                      y1={y(1 - result.reference / (metric === "winRate" ? 100 : result.yMaximum))}
                      y2={y(1 - result.reference / (metric === "winRate" ? 100 : result.yMaximum))}
                    />
                  )}
                  <text x="409" y="355" textAnchor="middle">
                    出战场次
                  </text>
                </svg>
                {result.points.map((p) => (
                  <button
                    key={p.vehicle.id}
                    type="button"
                    className={`wt-strength-point is-${p.band}`}
                    style={{ left: `${x(p.x) / 8}%`, top: `${y(p.y) / 3.6}%` }}
                    onClick={() => setSelected(p.vehicle.id)}
                    aria-label={`${vehicleDisplayName(p.vehicle.name)}，${statsNumber(p.vehicle.battles)} 场，${show(p.value)}，${bands[p.band]}`}
                  >
                    <i />
                  </button>
                ))}
              </fieldset>
            </div>
            <div className="wt-strength-legend">
              {Object.entries(bands).map(([id, label]) => (
                <span key={id}>
                  <i className={`is-${id}`} />
                  {label}
                </span>
              ))}
              <span>当前汇总 {show(result.reference)}</span>
              <span>常用门槛 {statsNumber(result.usageBoundary)} 场</span>
            </div>
            <p className="wt-record-fine">
              出战场次不低于当前载具中位数、表现达到本人当前筛选汇总的标为主力，低于汇总的标为待提升。K/D
              为 ∞ 的载具单列于顶部。
            </p>
            <div className="wt-analysis-toolbar">
              <GameSelect
                aria-label="筛选主力或短板"
                value={band}
                onValueChange={(v) => {
                  setBand(v);
                  setPage(1);
                }}
              >
                <option value="all">全部载具</option>
                {Object.entries(bands).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </GameSelect>
              <span>{rows.length} 辆</span>
            </div>
            <div className="wt-strength-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>载具</th>
                    <th>出战场次</th>
                    <th>胜率</th>
                    <th>综合 K/D</th>
                    <th>分类</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice((current - 1) * 12, current * 12).map((p) => {
                    const win = vehicleAnalysisValue(p.vehicle, "winRate");
                    return (
                      <tr key={p.vehicle.id}>
                        <th scope="row">
                          <button
                            className="wt-record-link"
                            onClick={() => setSelected(p.vehicle.id)}
                          >
                            {vehicleDisplayName(p.vehicle.name)}
                          </button>
                        </th>
                        <td>{statsNumber(p.vehicle.battles)}</td>
                        <td>{win == null ? "—" : `${Number(win).toFixed(1)}%`}</td>
                        <td>{statsRatio(vehicleAnalysisValue(p.vehicle, "kd"))}</td>
                        <td>{bands[p.band]}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!rows.length && <p>当前分类暂无载具。</p>}
            {pages > 1 && (
              <nav className="wt-analysis-pages" aria-label="主力载具分页">
                <button disabled={current === 1} onClick={() => setPage(current - 1)}>
                  上一页
                </button>
                <span>
                  {current} / {pages}
                </span>
                <button disabled={current === pages} onClick={() => setPage(current + 1)}>
                  下一页
                </button>
              </nav>
            )}
          </>
        ) : (
          <p className="wt-record-empty">
            当前筛选下暂无计数完整的载具，可降低最低场次或更换筛选。
          </p>
        )}
        {result.excluded > 0 && (
          <p className="wt-record-fine">
            {result.excluded} 辆未满足最低场次或计数不完整，未进入散点图。
          </p>
        )}
      </div>
      {vehicle && (
        <PlayerAnalysisVehicles
          key={`${mode}:${vehicle.id}`}
          title={`${vehicleDisplayName(vehicle.name)} · 战绩明细`}
          vehicles={[vehicle]}
          mode={mode}
          close={() => setSelected("")}
        />
      )}
    </section>
  );
}
