import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Modal } from "./Modal";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { gaijinRequest } from "./gaijin-request";
import { readBattleReview, type BattleAnalytics } from "./recent-battle-analytics-model";
import type { GaijinBattle } from "./gaijin-model";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import { useVehicleCatalog } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import { VehicleThumbnail } from "./VehicleThumbnail";
import { vehicleDisplayName } from "./vehicle-display-name";
import "./battle-review.css";
const modes: Record<string, string> = { ab: t("街机"), rb: t("历史"), sb: t("全真"), pve: "突击 PvE" };
const metrics = { research: t("场均研发"), kills: t("场均击杀"), winRate: t("胜率") };
const fmt = (n: number | null, s = "") => (n == null ? "—" : n.toLocaleString("zh-CN") + s);
type Metric = keyof typeof metrics;
function Trend({
  view,
  metric,
  day,
  select,
}: {
  view: BattleAnalytics;
  metric: Metric;
  day: string;
  select: (id: string) => void;
}) {
 useLocale();
  const gradient = useId();
  const [hover, setHover] = useState("");
  const dates = view.days;
  const focus = dates.find((d) => d.id === (hover || day)) ?? dates.at(-1);
  if (!focus) return <p>暂无每日数据</p>;
  const suffix = metric === "winRate" ? "%" : metric === "research" ? " RP" : "";
  const change = focus.comparisons[metric];
  const peak = Math.max(0, ...dates.map((d) => d.stats[metric].value ?? 0));
  const step = 10 ** Math.floor(Math.log10(peak || 1));
  const ceiling = metric === "winRate" ? 100 : Math.ceil((peak || 1) / step) * step;
  const y = (n: number) => 150 - (130 * n) / ceiling;
  const points = dates.map((d, i) => ({
    d,
    x: ((i + 0.5) * 700) / dates.length,
    n: d.stats[metric].value,
  }));
  const avg = view.stats[metric].value;
  return (
    <section className="wt-trend">
      <header>
        <h3>{metrics[metric]}趋势</h3>
        <span>虚线 · 七日均值 {fmt(avg, suffix)}</span>
      </header>
      <div className="wt-trend-scroll">
        <div className="wt-trend-frame" style={{ minWidth: dates.length * 68 + 54 }}>
          <div className="wt-plot">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <div className="wt-gridline" key={t} style={{ top: y(ceiling * t) }}>
                <span>{fmt(ceiling * t, metric === "winRate" ? "%" : "")}</span>
              </div>
            ))}
            <svg
              width="100%"
              height="160"
              viewBox="0 0 700 160"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".35" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
                </linearGradient>
              </defs>
              {points.map(({ d, n, x }, i) => {
                const prev = points[i - 1];
                if (
                  n == null ||
                  prev?.n == null ||
                  Date.parse(d.id) - Date.parse(prev.d.id) > 86400000
                )
                  return null;
                const line = `M${prev.x},${y(prev.n)} L${x},${y(n)}`;
                return (
                  <g key={d.id}>
                    <path d={line + ` V150 H${prev.x} Z`} fill={`url(#${gradient})`} />
                    <path
                      d={line}
                      vectorEffect="non-scaling-stroke"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      fill="none"
                    />
                  </g>
                );
              })}
              {avg != null && (
                <line
                  x1="0"
                  x2="700"
                  y1={y(avg)}
                  y2={y(avg)}
                  stroke="currentColor"
                  strokeDasharray="5 5"
                  opacity=".7"
                />
              )}
            </svg>
            <div className="wt-plot-buttons">
              {points.map(({ d, n }) => (
                <button
                  key={d.id}
                  aria-pressed={day === d.id}
                  data-focus={focus === d}
                  onFocus={() => setHover(d.id)}
                  onBlur={() => setHover("")}
                  onMouseEnter={() => setHover(d.id)}
                  onMouseLeave={() => setHover("")}
                  onClick={() => select(day === d.id ? "" : d.id)}
                >
                  <span style={{ top: n == null ? 80 : y(n) }}>
                    {fmt(n, metric === "winRate" ? "%" : "")}
                  </span>
                  {n != null && <i style={{ top: y(n) }} />}
                  {d.id.slice(5).replace("-", "/")}
                  <small>{d.ids.length}{t("场")}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <footer>
        <strong>
          {focus.id.slice(5)}　{fmt(focus.stats[metric].value, suffix)}
        </strong>
        {change && (
          <span>
            较其余对战日{" "}
            <b data-up={change.change >= 0}>
              {change.change > 0 ? "+" : ""}
              {fmt(change.change, metric === "winRate" ? " 个百分点" : suffix)}
            </b>
          </span>
        )}
        <small>选择日期查看单局</small>
      </footer>
    </section>
  );
}

export function BattleReview({
  uid,
  records,
  close,
  title,
  detail,
}: {
  uid: string;
  records: GaijinBattle[];
  close: () => void;
  title: (b: GaijinBattle) => ReactNode;
  detail: (b: GaijinBattle) => ReactNode;
}) {
 useLocale();
  const [views, setViews] = useState<BattleAnalytics[]>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [division, setDivision] = useState("");
  const [mode, setMode] = useState("");
  const [country, setCountry] = useState("");
  const [metric, setMetric] = useState<keyof typeof metrics>("research");
  const [day, setDay] = useState("");
  const [battle, setBattle] = useState("");
  const facts = useVehicleCatalog(records.map((b) => statsCountryId(b.country)));
  useEffect(() => {
    const c = new AbortController();
    void gaijinRequest("account/gaijin/battles/analytics", undefined, c.signal)
      .then((res) => readBattleReview(res, uid))
      .then((v) => {
        if (!c.signal.aborted) setViews(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : "分析读取失败");
      });
    return () => c.abort();
  }, [uid, retry]);
  const divisions = [...new Set(views?.map((v) => v.division))];
  const group = views?.filter((v) => v.division === (division || divisions[0])) ?? [];
  const choices = group.filter((v) => !v.country);
  const rows = group.filter((v) => v.mode === (mode || choices[0]?.mode));
  const view = rows.find((v) => v.country === country);
  const active = view?.days.find((d) => d.id === day);
  const stats = active?.stats ?? view?.stats;
  const [rank, setRank] = useState<"kills" | "vehicle" | "modification">("kills");
  const ranking = view
    ? rank === "kills"
      ? view.vehicles
      : view.research.filter((r) => r.kind === rank)
    : [];
  const top = Math.max(0.01, ...ranking.map((r) => ("average" in r ? r.average : (r.rp ?? 0))));
  const count = active?.ids.length ?? view?.count ?? 0;
  const reset = () => {
    setDay("");
    setBattle("");
  };
  return (
    <Modal title={t("七日对战分析")} className="wt-review-dialog" close={close}>
      <div className="wt-review">
        {!views &&
          (error ? (
            <p role="alert">
              {error}{" "}
              <GameButton
                onClick={() => {
                  setError("");
                  setRetry(retry + 1);
                }}
              >{t("重试")}</GameButton>
            </p>
          ) : (
            <output>正在读取对局…</output>
          ))}
        {views && !views.length && <p>近七天没有可分析的对局。</p>}
        {!!views?.length && (
          <div className="wt-review-tools">
            <GameSelect
              aria-label={t("军种")}
              value={division || divisions[0]}
              onValueChange={(v) => {
                setDivision(v);
                setMode("");
                setCountry("");
                reset();
              }}
            >
              {divisions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </GameSelect>
            <GameSelect
              aria-label={t("模式")}
              value={mode || choices[0]?.mode || ""}
              onValueChange={(v) => {
                setMode(v);
                setCountry("");
                reset();
              }}
            >
              {choices.map((v) => (
                <option key={v.mode} value={v.mode}>
                  {modes[v.mode] ?? t("其他")} · {v.count}{t("场")}</option>
              ))}
            </GameSelect>
            <GameSelect
              countryFlags
              aria-label={t("国家")}
              value={country || "all"}
              onValueChange={(v) => {
                setCountry(v === "all" ? "" : v);
                reset();
              }}
            >
              {rows.map((v) => (
                <option key={v.country} value={v.country || "all"}>
                  {v.country ? statsCountryLabel(v.country) : t("全部国家")} · {v.count}{t("场")}</option>
              ))}
            </GameSelect>
          </div>
        )}
        {view && stats && (
          <>
            <div className="wt-review-main" data-metric={metric}>
              <section className="wt-outcome">
                <h3>{active ? active.id : "七日战况"}</h3>
                <div
                  className="wt-win-donut"
                  style={{
                    background: `conic-gradient(var(--wt-win) 0 ${(100 * stats.wins) / Math.max(1, count)}%,var(--wt-loss) 0 ${(100 * stats.winRate.count) / Math.max(1, count)}%,var(--wt-line) 0)`,
                  }}
                >
                  <div>
                    <b>{fmt(stats.winRate.value, "%")}</b>{t("胜率")}</div>
                </div>
                <div className="wt-outcome-key">
                  <span>{count}{t("场")}</span>
                  <span>{stats.wins} 胜</span>
                  <span>{stats.winRate.count - stats.wins} 负</span>
                  {count > stats.winRate.count && <span>{count - stats.winRate.count}{t("未知")}</span>}
                </div>
                <dl>
                  <dt>七日研发</dt>
                  <dd>{fmt(view.totals.researchPoints, " RP")}</dd>
                  <dt>七日银狮</dt>
                  <dd>{fmt(view.totals.silverLions)}</dd>
                </dl>
              </section>
              <div className="wt-review-chart">
                <div className="wt-review-metrics">
                  {(Object.keys(metrics) as Metric[]).map((k) => (
                    <button key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}>
                      {metrics[k]}
                      <b>{fmt(stats[k].value, k === "winRate" ? "%" : "")}</b>
                    </button>
                  ))}
                </div>
                <Trend
                  view={view}
                  metric={metric}
                  day={day}
                  select={(id) => {
                    setDay(id);
                    setBattle("");
                  }}
                />
              </div>
            </div>
            {active && (
              <section>
                <GameButton onClick={reset}>返回七日汇总</GameButton>
                {records
                  .filter((b) => active.ids.includes(b.id))
                  .map((b) => (
                    <div key={b.id}>
                      <button
                        className="wt-review-row"
                        aria-expanded={battle === b.id}
                        onClick={() => setBattle(battle === b.id ? "" : b.id)}
                      >
                        {new Date(b.time * 1000).toLocaleTimeString("zh-CN")} · {title(b)}
                        <b>{fmt(b.researchPoints, " RP")}</b>
                      </button>
                      {battle === b.id && detail(b)}
                    </div>
                  ))}
              </section>
            )}
            <div className="wt-review-bottom">
              <section className="wt-rank">
                <div className="wt-rank-tabs">
                  {(["kills", "vehicle", "modification"] as const).map((kind) => (
                    <button key={kind} aria-pressed={rank === kind} onClick={() => setRank(kind)}>
                      {
                        { kills: t("载具场均击杀"), vehicle: t("载具研发"), modification: t("配件研发") }[
                          kind
                        ]
                      }
                    </button>
                  ))}
                </div>
                <div className="wt-rank-list" key={rank}>
                  {!ranking.length && <p>暂无该项数据</p>}
                  {ranking.map((r, i) => {
                    const kind = rank;
                    const value = "average" in r ? r.average : r.rp;
                    const unit = facts.get(r.id);
                    const mod =
                      unit && "modificationId" in r && kind === "modification"
                        ? vehicleStore
                            .getCountry(unit.country ?? "")
                            ?.value.modifications[r.id]?.items.find(
                              (m) => m.id === r.modificationId,
                            )
                        : null;
                    return (
                      <div className="wt-review-row" key={i}>
                        <small>{String(i + 1).padStart(2, "0")}</small>
                        {unit && <VehicleThumbnail unit={unit} />}
                        <span>
                          {unit ? vehicleDisplayName(unit.nameZhCN || unit.name) : "未知载具"}
                          {kind === "modification" && " · " + (mod?.name || "未知配件")}
                          <span className="wt-rank-track">
                            <i style={{ width: ((value ?? 0) / top) * 100 + "%" }} />
                          </span>
                        </span>
                        <b>
                          {"average" in r
                            ? r.battles + " 场 · " + fmt(r.average)
                            : fmt(r.rp, " RP")}
                        </b>
                      </div>
                    );
                  })}
                </div>
              </section>
              <section className="wt-review-notes">
                <h3>{t("七日观察")}</h3>
                {view.progress && (
                  <p>
                    {view.progress.latest}{t("对比")}{view.progress.previous} · 场均研发{" "}
                    {view.progress.average > 0 ? "+" : ""}
                    {fmt(view.progress.average, " RP")}
                  </p>
                )}
                {view.insights.map((t) => (
                  <p key={t}>{t}</p>
                ))}
                {!view.insights.length && !view.progress && <p>暂无可比较的对战数据</p>}
              </section>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
