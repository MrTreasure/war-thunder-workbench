import { Fragment, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useGaijin } from "./GaijinContext";
import { GaijinAccountPanel } from "./GaijinLogin";
import { gaijinRequest } from "./gaijin-request";
import { recentBattlesCache } from "./recent-battles-cache";
import {
  battleCombatTotals,
  battleResearchTotal,
  groupRecentBattles,
  readRecentBattles,
} from "./recent-battles-model";
import { battleSettlementRows } from "./battle-settlement";
import { battleEventLabels, battleRewardLabels, type BattleEvent } from "./battle-details-model";
import type { GaijinBattle } from "./gaijin-model";
import { useVehicleCatalog } from "./vehicle-catalog";
import { statsCountryFlag, statsCountryId } from "./stats-country";
import { vehicleDisplayName } from "./vehicle-display-name";
import { VehicleTile } from "./VehicleTile";
import { Modal } from "./Modal";
import { ResearchPoints } from "./ResearchPoints";
import { BattleBoosters } from "./BattleBoosters";
import { staticAssetURL } from "./static-asset-url";
import { vehicleStore } from "./vehicle-store";
import type { Vehicle } from "./models";
import { modificationAmmunitionImage } from "./modification-ammunition";
import missionLocalization from "../data/battle-mission-localization.json";
import resultIcons from "../data/battle-result-icons.json";
import reportAssets from "../data/player-report-assets.json";
import "./recent-battles.css";

const number = (value: number | null | undefined) =>
  value == null ? "—" : value.toLocaleString("zh-CN");
const date = (time: number) => new Date(time * 1000).toLocaleString("zh-CN");
const labels = missionLocalization.labels as Record<string, string>;
function title(battle: GaijinBattle) {
  const parts = battle.locName?.split(";").filter(Boolean) || [];
  const names = parts.map((key) => labels[key] || (key.length === 1 ? key : ""));
  return parts.length && names.every(Boolean)
    ? names.join("")
    : labels[`missions/${battle.mission}`] || "对局";
}
function Silver({ value }: { value: number | null }) {
  return (
    <span className="wt-battle-currency">
      {number(value)}
      <img src={reportAssets.silverLionsIcon} width={18} height={18} alt="银狮" />
    </span>
  );
}
function Heading({ battle }: { battle: GaijinBattle }) {
  const flag = statsCountryFlag(battle.country);
  return (
    <span className="wt-battle-heading">
      {battle.win !== null && (
        <img
          src={staticAssetURL(resultIcons.icons[battle.win ? "victory" : "defeat"].url)}
          width={20}
          height={20}
          alt={battle.win ? "胜利" : "失败"}
        />
      )}
      {flag && <img src={flag.url} width={24} height={16} alt={flag.name} />}
      <strong>
        {battle.win === null ? "" : battle.win ? "胜利 · " : "失败 · "}
        {title(battle)}
      </strong>
      <span>{date(battle.time)}</span>
      <span>
        {battle.mission.includes("PvE")
          ? "突击 PvE"
          : { ab: "街机", rb: "历史", sb: "全真" }[battle.mode] || ""}
      </span>
      {battle.earlyLeave && <span>提前离开</span>}
    </span>
  );
}

export default function RecentBattles() {
  const { user, identityVersion, login } = useWorkbenchAccount();
  const { allowed, status, error: statusError, refresh } = useGaijin();
  const scope = `${user?.id}:${identityVersion}:${status?.status}:${status?.uid}`;
  const [saved, setSaved] = useState<{ scope: string; items: GaijinBattle[] } | null>(null);
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ scope: string; attempt: number } | null>(null);
  const [selected, setSelected] = useState<{ scope: string; id: string } | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const records = saved?.scope === scope ? saved.items : null;
  const battle =
    selected?.scope === scope ? records?.find((item) => item.id === selected.id) : null;
  const busy =
    status?.status === "connected" && (settled?.scope !== scope || settled.attempt !== attempt);
  const error = failure?.scope === scope ? failure.message : status === null ? statusError : "";
  const facts = useVehicleCatalog((records || []).map((row) => statsCountryId(row.country)));
  useEffect(() => {
    if (!allowed || status?.status !== "connected" || !status.uid) return;
    const controller = new AbortController();
    void recentBattlesCache
      .load(
        scope,
        async () => {
          // The shared read may outlive the page; only its original account scope can render it.
          const response = await gaijinRequest<{ cacheExpiresAt?: string }>(
            "account/gaijin/battles",
          );
          return {
            items: readRecentBattles(response, status.uid!),
            cacheExpiresAt: response.cacheExpiresAt,
          };
        },
        attempt > 0,
      )
      .then((items) => {
        if (!controller.signal.aborted) {
          setSaved({ scope, items });
          setFailure(null);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setFailure({ scope, message: cause instanceof Error ? cause.message : "对局读取失败" });
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettled({ scope, attempt });
      });
    return () => controller.abort();
  }, [allowed, scope, status?.status, status?.uid, attempt]);
  return (
    <main className="wt-battles-page">
      <header className="wt-battles-toolbar">
        <div>
          <h1>最近对战 · Gaijin</h1>
          <Link to="/stats">返回战绩</Link>
        </div>
        {allowed && status?.status === "connected" && (
          <button type="button" disabled={busy} onClick={() => setAttempt((v) => v + 1)}>
            {busy ? "读取中…" : "刷新对局"}
          </button>
        )}
      </header>
      {!user ? (
        <button type="button" onClick={() => void login()}>
          登录工作台
        </button>
      ) : !allowed ? (
        <p>当前账号暂未开放 Gaijin 接入。</p>
      ) : status === null ? (
        <>
          {!statusError && <output>正在读取 Gaijin 连接状态…</output>}
          {statusError && (
            <button type="button" onClick={() => void refresh().catch(() => {})}>
              重新读取
            </button>
          )}
        </>
      ) : status.status !== "connected" ? (
        <>
          <p>连接 Gaijin 账号后查看对战与收益。</p>
          <button type="button" onClick={() => setLoginOpen(true)}>
            Gaijin 账号
          </button>
        </>
      ) : (
        <>
          {busy && <output>正在读取对局…</output>}
          {records?.length === 0 && <p>暂无可用的最近对战记录。</p>}
          {records &&
            groupRecentBattles(records).map((round) => (
              <details className="wt-battle-round" key={round.id}>
                <summary>
                  <strong>
                    {date(round.start)} — {new Date(round.end * 1000).toLocaleTimeString("zh-CN")}
                  </strong>
                  <span>
                    {round.items.length} 场 · {round.items.filter((row) => row.win === true).length}{" "}
                    胜 / {round.items.filter((row) => row.win === false).length} 负
                  </span>
                  <ResearchPoints>{number(round.researchPoints)}</ResearchPoints>
                  <Silver value={round.silverLions} />
                  <span>{number(round.rpPerHour)} RP / 小时</span>
                </summary>
                <div className="wt-battle-list">
                  {round.items.map((item) => (
                    <button
                      type="button"
                      className="wt-battle-row"
                      key={item.id}
                      onClick={() => setSelected({ scope, id: item.id })}
                    >
                      <Heading battle={item} />
                      <span className="wt-battle-metrics">
                        <ResearchPoints>{number(item.researchPoints)}</ResearchPoints>
                        <Silver value={item.silverLions} />
                        <span>
                          击毁 / 死亡 / 助攻 / 占点：
                          {battleCombatTotals(item).map(number).join(" / ")}
                        </span>
                      </span>
                      <span>
                        {item.playedVehicles
                          .map((id) => facts.get(id))
                          .filter((v) => !!v)
                          .map((v) => vehicleDisplayName(v.nameZhCN || v.name))
                          .join(" · ")}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {loginOpen && allowed && (
        <Modal title="Gaijin 账号" className="wt-account-dialog" close={() => setLoginOpen(false)}>
          <GaijinAccountPanel
            key={`${user?.id}:${identityVersion}`}
            close={() => setLoginOpen(false)}
          />
        </Modal>
      )}
      {battle && (
        <Modal
          title={<Heading battle={battle} />}
          className="wt-battle-dialog"
          close={() => setSelected(null)}
        >
          <BattleDetail battle={battle} />
        </Modal>
      )}
    </main>
  );
}

function Event({ event, name }: { event: BattleEvent; name: (id: string | null) => string }) {
  return (
    <li>
      <strong>{battleEventLabels[event.kind]}</strong>
      {event.seconds !== null && (
        <span>
          {Math.floor(event.seconds / 60)}:{String(Math.floor(event.seconds % 60)).padStart(2, "0")}
        </span>
      )}
      <span>
        {name(event.unitId)}
        {name(event.targetId) && ` → ${name(event.targetId)}`}
      </span>
      <dl>
        {Object.entries(battleRewardLabels).map(([key, label]) => {
          const value = event.rewards[key as keyof typeof event.rewards];
          return value == null ? null : (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {key.startsWith("rp") ? (
                  <ResearchPoints>+{number(value)}</ResearchPoints>
                ) : (
                  <Silver value={value} />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}
function BattleDetail({ battle }: { battle: GaijinBattle }) {
  const facts = useVehicleCatalog([statsCountryId(battle.country)]);
  const name = (id: string | null) => {
    const unit = id ? facts.get(id) : null;
    return !id ? "" : unit ? vehicleDisplayName(unit.nameZhCN || unit.name) : "载具资料未收录";
  };
  return (
    <div className="wt-battle-detail">
      <section>
        <h3>出战载具</h3>
        <div className="wt-battle-vehicles">
          {battle.playedVehicles.map((id) => {
            const unit = facts.get(id),
              combat = battle.vehicleCombat?.find((row) => row.id === id);
            return (
              <div key={id}>
                {unit ? (
                  <VehicleTile
                    unit={unit}
                    country={unit.country}
                    showAcquisition={false}
                    showResearchProgress={false}
                  />
                ) : (
                  <p>载具资料未收录</p>
                )}
                {combat && (
                  <p>
                    击毁 {number(combat.kills)} · 重伤 {number(combat.criticalHits)} · 死亡{" "}
                    {number(combat.deaths)}
                    {combat.deathsEstimated ? "（估计）" : ""}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
      <section>
        <h3>收益明细</h3>
        <div className="wt-battle-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">项目</th>
                <th scope="col">次数</th>
                <th scope="col">银狮</th>
                <th scope="col">研发点</th>
              </tr>
            </thead>
            <tbody>
              {battleSettlementRows(battle).map((row) => (
                <Fragment key={row.id}>
                  <tr>
                    <th scope="row">{row.label}</th>
                    <td>{row.count ?? "—"}</td>
                    <td>{row.silver !== null && <Silver value={row.silver} />}</td>
                    <td>
                      {row.research !== null && (
                        <ResearchPoints>{number(row.research)}</ResearchPoints>
                      )}
                    </td>
                  </tr>
                  {(row.id === "airKill" || row.id === "groundKill") && (
                    <tr>
                      <td colSpan={4}>
                        <details>
                          <summary aria-label={`展开${row.label}`}>展开{row.label}</summary>
                          <ul className="wt-battle-events">
                            {battle.details?.events
                              .filter((event) => event.kind === row.id)
                              .map((event, index) => (
                                <Event key={index} event={event} name={name} />
                              ))}
                          </ul>
                        </details>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {battle.details?.activity != null && (
          <p>活跃度 {Math.round(battle.details.activity * 100)}%</p>
        )}
      </section>
      {(["vehicle", "modification"] as const).map((kind) => {
        const entries = battle.research.filter((row) => row.kind === kind);
        return entries.length ? (
          <section key={kind}>
            <h3>
              {kind === "vehicle" ? "载具研发" : "配件研发"}{" "}
              <ResearchPoints>+{number(battleResearchTotal(battle, kind))}</ResearchPoints>
            </h3>
            <div className="wt-battle-vehicles">
              {entries.map((row, index) => {
                const unit = facts.get(row.id);
                const mod =
                  kind === "modification"
                    ? vehicleStore
                        .getCountry(unit?.country || statsCountryId(battle.country))
                        ?.value.modifications[row.id]?.items.find(
                          (item) => item.id === row.modificationId,
                        )
                    : null;
                const image = mod ? modificationAmmunitionImage(unit as Vehicle, mod) : null;
                return (
                  <div key={`${row.id}:${row.modificationId}:${index}`}>
                    {unit ? (
                      <VehicleTile
                        unit={unit}
                        country={unit.country}
                        showAcquisition={false}
                        showResearchProgress={false}
                      />
                    ) : (
                      <p>载具资料未收录</p>
                    )}
                    {kind === "modification" && (
                      <p>
                        {image && <img src={image} width={40} height={32} alt="" />}
                        {mod?.name || "配件资料未收录"}
                      </p>
                    )}
                    <ResearchPoints>+{number(row.rp)}</ResearchPoints>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      })}
      <BattleBoosters ids={battle.boosters} />
      {!!battle.details?.events.length && (
        <details>
          <summary>全部战斗事件（{battle.details.events.length}）</summary>
          <ul className="wt-battle-events">
            {battle.details.events.map((event, index) => (
              <Event key={index} event={event} name={name} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
