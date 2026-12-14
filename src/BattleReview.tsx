import { useEffect, useState, type ReactNode } from "react";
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
const modes: Record<string, string> = { ab: "街机", rb: "历史", sb: "全真", pve: "突击 PvE" };
const metrics = { research: "场均研发", kills: "场均击杀", winRate: "胜率" };
const fmt = (n: number | null, s = "") => (n == null ? "—" : n.toLocaleString("zh-CN") + s);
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
  const max = Math.max(1, ...(view?.days.map((d) => d.stats[metric].value ?? 0) ?? []));
  const change = (active ?? view?.days.at(-1))?.comparisons[metric];
  const reset = () => {
    setDay("");
    setBattle("");
  };
  return (
    <Modal title="七日对战分析" className="wt-review-dialog" close={close}>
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
              >
                重试
              </GameButton>
            </p>
          ) : (
            <output>正在读取对局…</output>
          ))}
        {views && !views.length && <p>近七天没有可分析的对局。</p>}
        {!!views?.length && (
          <div className="wt-review-tools">
            <GameSelect
              aria-label="军种"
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
              aria-label="模式"
              value={mode || choices[0]?.mode || ""}
              onValueChange={(v) => {
                setMode(v);
                setCountry("");
                reset();
              }}
            >
              {choices.map((v) => (
                <option key={v.mode} value={v.mode}>
                  {modes[v.mode] ?? "其他"} · {v.count} 场
                </option>
              ))}
            </GameSelect>
            <GameSelect
              countryFlags
              aria-label="国家"
              value={country || "all"}
              onValueChange={(v) => {
                setCountry(v === "all" ? "" : v);
                reset();
              }}
            >
              {rows.map((v) => (
                <option key={v.country} value={v.country || "all"}>
                  {v.country ? statsCountryLabel(v.country) : "全部国家"} · {v.count} 场
                </option>
              ))}
            </GameSelect>
          </div>
        )}
        {view && stats && (
          <>
            <section>
              <h3>
                {day || "近七天"} · {active?.ids.length ?? view.count} 场 · {stats.wins} 胜
              </h3>
              <div className="wt-review-tools">
                {(Object.keys(metrics) as (keyof typeof metrics)[]).map((k) => (
                  <button key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}>
                    {metrics[k]} <b>{fmt(stats[k].value, k === "winRate" ? "%" : "")}</b>
                  </button>
                ))}
              </div>
              <div className="wt-review-days">
                {view.days.map((d) => {
                  const n = d.stats[metric].value;
                  return (
                    <button
                      key={d.id}
                      aria-pressed={day === d.id}
                      onClick={() => {
                        setDay(day === d.id ? "" : d.id);
                        setBattle("");
                      }}
                    >
                      <b>{fmt(n, metric === "winRate" ? "%" : "")}</b>
                      <i style={{ height: ((n ?? 0) / max) * 80 }} />
                      {d.id.slice(5)}
                      <small>{d.ids.length} 场</small>
                    </button>
                  );
                })}
              </div>
              {change && (
                <p>
                  近期 {fmt(change.recent.value)} · 前期 {fmt(change.prior.value)} · 变化{" "}
                  {change.change > 0 ? "+" : ""}
                  {fmt(change.change, metric === "winRate" ? " 个百分点" : "")}
                </p>
              )}
              {active && (
                <>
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
                </>
              )}
            </section>
            <section>
              <h3>
                七日总结 · {fmt(view.totals.researchPoints, " RP")} ·{" "}
                {fmt(view.totals.silverLions, " 银狮")}
              </h3>
              {view.insights.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </section>
            <div className="wt-review-columns">
              {(["kills", "vehicle", "modification"] as const).map((kind) => (
                <section key={kind}>
                  <h3>
                    {{ kills: "载具场均击杀", vehicle: "载具研发", modification: "配件研发" }[kind]}
                  </h3>
                  {(kind === "kills"
                    ? view.vehicles
                    : view.research.filter((r) => r.kind === kind)
                  ).map((r, i) => {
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
                        {unit && <VehicleThumbnail unit={unit} />}
                        <span>
                          {unit ? vehicleDisplayName(unit.nameZhCN || unit.name) : "未知载具"}
                          {kind === "modification" && " · " + (mod?.name || "未知配件")}
                        </span>
                        <b>
                          {"average" in r
                            ? r.battles + " 场 · " + fmt(r.average)
                            : fmt(r.rp, " RP")}
                        </b>
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
