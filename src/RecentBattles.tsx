import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useGaijin } from "./GaijinContext";
import { GaijinAccountPanel } from "./GaijinLogin";
import { gaijinRequest } from "./gaijin-request";
import { recentBattlesCache } from "./recent-battles-cache";
import {
  battleCombatTotals,
  readRecentBattleResponse,
  readRecentBattleDetail,
} from "./recent-battles-model";
import { BattleReview } from "./BattleReview";
import { battleSettlementRows } from "./battle-settlement";
import type { GaijinBattle } from "./gaijin-model";
import { useVehicleCatalog } from "./vehicle-catalog";
import { statsCountryFlag, statsCountryId } from "./stats-country";
import { vehicleDisplayName } from "./vehicle-display-name";
import { VehicleTile } from "./VehicleTile";
import { VehicleThumbnail } from "./VehicleThumbnail";
import { Chevron } from "./components/Chevron";
import { GameButton } from "./components/GameButton";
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
  value == null ? "" : value.toLocaleString("zh-CN");
const date = (time: number) => new Date(time * 1000).toLocaleString("zh-CN");
const labels = missionLocalization.labels as Record<string, string>;
function title(battle: GaijinBattle) {
  const parts = battle.locName?.split(";").filter(Boolean) || [];
  const names = parts.map((key) => labels[key] || (key.length === 1 ? key : ""));
  return parts.length && names.every(Boolean)
    ? names.join("")
    : labels[`missions/${battle.mission}`] || t("对局");
}
function Silver({ value }: { value: number | null }) {
 useLocale();
  return (
    <span className="wt-battle-currency">
      {value != null && (
        <>
          {number(value)}
          <img src={reportAssets.silverLionsIcon} width={18} height={18} alt={t("银狮")} />
        </>
      )}
    </span>
  );
}
function BattleResearchPoints({ value }: { value: number | null }) {
 useLocale();
  return value === null ? (
    <span className="wt-research-points" />
  ) : (
    <ResearchPoints>{number(value)}</ResearchPoints>
  );
}
const layoutQuery = "(min-width: 1120px)";
const wideLayout = () => window.matchMedia(layoutQuery).matches;
function subscribeLayout(notify: () => void) {
  const media = window.matchMedia(layoutQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
const battleMode = (battle: GaijinBattle) =>
  battle.mission.includes("PvE")
    ? "突击 PvE"
    : { ab: t("街机"), rb: t("历史"), sb: t("全真") }[battle.mode] || "";
function Heading({ battle }: { battle: GaijinBattle }) {
 useLocale();
  const flag = statsCountryFlag(battle.country);
  return (
    <span
      className="wt-battle-heading"
      data-result={battle.win === null ? "unknown" : battle.win ? "victory" : "defeat"}
    >
      {battle.win !== null && (
        <img
          className="wt-battle-result-icon"
          src={staticAssetURL(resultIcons.icons[battle.win ? "victory" : "defeat"].url)}
          width={24}
          height={24}
          alt=""
        />
      )}
      <strong className="wt-battle-outcome">
        {battle.win === null ? "战斗结束" : battle.win ? "任务完成" : "任务失败"}
      </strong>
      <span className="wt-battle-mission">
        {flag && <img src={flag.url} width={24} height={16} alt={flag.name} />}
        {title(battle)}
      </span>
      <span className="wt-battle-meta">
        <time dateTime={new Date(battle.time * 1000).toISOString()}>{date(battle.time)}</time>
        {battleMode(battle) && <span>{battleMode(battle)}</span>}
        {battle.earlyLeave && <span>提前离开</span>}
      </span>
    </span>
  );
}
function sessionTimeRange(start: number, end: number) {
  const first = new Date(start * 1000),
    last = new Date(end * 1000);
  const time = (date: Date) =>
    date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  const endDate =
    first.toDateString() === last.toDateString() ? "" : `${last.getMonth() + 1}/${last.getDate()} `;
  return `${time(first)} — ${endDate}${time(last)}`;
}
function BattleResultHeader({ battle }: { battle: GaijinBattle }) {
 useLocale();
  return (
    <header className="wt-battle-result-header">
      <Heading battle={battle} />
      <dl className="wt-battle-total">
        <div>
          <dt>银狮收益</dt>
          <dd>
            <Silver value={battle.silverLions} />
          </dd>
        </div>
        <div>
          <dt>研发点收益</dt>
          <dd>
            <BattleResearchPoints value={battle.researchPoints} />
          </dd>
        </div>
      </dl>
    </header>
  );
}

export default function RecentBattles() {
 useLocale();
  const { user, identityVersion, login } = useWorkbenchAccount();
  const wide = useSyncExternalStore(subscribeLayout, wideLayout, () => true);
  const { allowed, status, error: statusError, refresh } = useGaijin();
  const scope = `${user?.id}:${identityVersion}:${status?.status}:${status?.uid}`;
  const [saved, setSaved] = useState<{ scope: string; items: GaijinBattle[] } | null>(null);
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ scope: string; attempt: number } | null>(null);
  const [selected, setSelected] = useState<{ scope: string; id: string | null } | null>(null);
  const [review, setReview] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const records = saved?.scope === scope ? saved.items : null;
  const selectedId = selected?.scope === scope ? selected.id : null;
  const battle = records?.find((item) => item.id === selectedId) ?? null;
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
            "account/gaijin/battles?summary=1",
          );
          return readRecentBattleResponse(response, status.uid!);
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
          <h1>战斗记录{records && <small>{records.length}{t("场")}</small>}</h1>
          <Link to="/stats">返回战绩</Link>
          {allowed && records?.length && status?.status === "connected" ? (
            <GameButton onClick={() => setReview(scope)}>{t("七日对战分析")}</GameButton>
          ) : null}
        </div>
        {allowed && status?.status === "connected" && (
          <GameButton
            busy={busy}
            onClick={() => {
              setSelected({ scope, id: null });
              setAttempt((v) => v + 1);
            }}
          >
            {busy ? t("读取中…") : "刷新"}
          </GameButton>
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
            <button type="button" onClick={() => void refresh().catch(() => {})}>{t("重新读取")}</button>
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
          {records && records.length > 0 && (
            <div className="wt-battles-workspace">
              <section className="wt-battle-log" aria-label="对战日志">
                <div className="wt-battle-log-label">
                  <span aria-hidden="true" />
                  <span>对战轮次</span>
                  <span>场次 / 胜负</span>
                  <span>银狮收益</span>
                  <span>{t("研发点")}</span>
                  <span>研发效率</span>
                </div>
                {recentBattlesCache.rounds(records).map((round, index) => (
                  <details className="wt-battle-round" key={round.id} open={index === 0}>
                    <summary>
                      <span className="wt-battle-round-title">
                        <strong>{new Date(round.start * 1000).toLocaleDateString("zh-CN")}</strong>
                        <span>{sessionTimeRange(round.start, round.end)}</span>
                      </span>
                      <span className="wt-battle-round-record">
                        <strong>{round.items.length}{t("场")}</strong>
                        <span>
                          <b>{round.wins} 胜</b> / {round.losses} 负
                        </span>
                      </span>
                      <span className="wt-battle-round-totals">
                        <Silver value={round.silverLions} />
                        <BattleResearchPoints value={round.researchPoints} />
                        <span className="wt-battle-round-rate">
                          {round.rpPerHour !== null && (
                            <>
                              <strong>{number(round.rpPerHour)}</strong>
                              <small>RP / 小时</small>
                            </>
                          )}
                        </span>
                      </span>
                    </summary>
                    <ul className="wt-battle-list">
                      {round.items.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className="wt-battle-row"
                            disabled={busy}
                            aria-pressed={battle?.id === item.id}
                            aria-expanded={wide ? battle?.id === item.id : undefined}
                            aria-controls={
                              wide && battle?.id === item.id ? "battle-inspector" : undefined
                            }
                            aria-haspopup={wide ? undefined : "dialog"}
                            onClick={() =>
                              setSelected({
                                scope,
                                id: wide && battle?.id === item.id ? null : item.id,
                              })
                            }
                          >
                            <Heading battle={item} />
                            <span className="wt-battle-log-rewards">
                              <Silver value={item.silverLions} />
                              <BattleResearchPoints value={item.researchPoints} />
                            </span>
                            <Chevron className="wt-battle-row-chevron" />
                            <span className="wt-battle-log-units">
                              {item.playedVehicles
                                .map((id) => facts.get(id))
                                .filter((v) => !!v)
                                .map((v) => vehicleDisplayName(v.nameZhCN || v.name))
                                .join(" · ")}
                            </span>
                          </button>
                          {wide && battle?.id === item.id && status.uid && (
                            <section
                              className="wt-battle-inspector"
                              id="battle-inspector"
                              aria-label="单局结算"
                            >
                              <ExpandedBattleDetail
                                key={`${scope}:${item.id}:${attempt}`}
                                battle={item}
                                scope={scope}
                                uid={status.uid}
                              />
                            </section>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </section>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {review === scope && allowed && status?.uid && records && (
        <BattleReview
          key={scope}
          uid={status.uid}
          records={records}
          close={() => setReview("")}
          title={title}
          detail={(item) => (
            <ExpandedBattleDetail key={item.id} battle={item} scope={scope} uid={status.uid!} />
          )}
        />
      )}
      {loginOpen && allowed && (
        <Modal title="Gaijin 账号" className="wt-account-dialog" close={() => setLoginOpen(false)}>
          <GaijinAccountPanel
            key={`${user?.id}:${identityVersion}`}
            close={() => setLoginOpen(false)}
          />
        </Modal>
      )}
      {!wide && battle && status?.uid && (
        <Modal
          title="战斗结算"
          className="wt-battle-dialog"
          close={() => setSelected({ scope, id: null })}
        >
          <div className="wt-battle-mobile-content">
            <BattleResultHeader battle={battle} />
            <ExpandedBattleDetail
              key={`${scope}:${battle.id}:${attempt}`}
              battle={battle}
              scope={scope}
              uid={status.uid}
            />
          </div>
        </Modal>
      )}
    </main>
  );
}

function ExpandedBattleDetail({
  battle,
  scope,
  uid,
}: {
  battle: GaijinBattle;
  scope: string;
  uid: string;
}) {
 useLocale();
  const [attempt, setAttempt] = useState(0);
  const [receipt, setReceipt] = useState<{
    attempt: number;
    value?: GaijinBattle;
    error?: string;
  } | null>(null);
  const current = receipt?.attempt === attempt ? receipt : null;
  useEffect(() => {
    if (battle.details) return;
    const controller = new AbortController();
    void recentBattlesCache
      .detail(scope, battle.id, async () => {
        const response = await gaijinRequest(
          `account/gaijin/battles/${encodeURIComponent(battle.id)}`,
        );
        return readRecentBattleDetail(response, uid, battle.id);
      })
      .then((value) => {
        if (!controller.signal.aborted) setReceipt({ attempt, value });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setReceipt({ attempt, error: cause instanceof Error ? cause.message : "对局读取失败" });
      });
    return () => controller.abort();
  }, [scope, uid, battle.id, battle.details, attempt]);
  if (battle.details) return <BattleDetail battle={battle} />;
  if (current?.value) return <BattleDetail battle={current.value} />;
  if (current?.error)
    return (
      <div className="wt-battle-detail" role="alert">
        <p>{current.error}</p>
        <GameButton onClick={() => setAttempt((value) => value + 1)}>{t("重试")}</GameButton>
      </div>
    );
  return (
    <output className="wt-battle-detail" aria-live="polite">
      正在读取对局详情…
    </output>
  );
}

function BattleDetail({ battle }: { battle: GaijinBattle }) {
 useLocale();
  const facts = useVehicleCatalog([statsCountryId(battle.country)]);
  const name = (id: string | null) => {
    const unit = id ? facts.get(id) : null;
    return !id ? "" : unit ? vehicleDisplayName(unit.nameZhCN || unit.name) : "载具资料未收录";
  };
  return (
    <div className="wt-battle-detail">
      <section className="wt-battle-combat-section">
        <h3>{t("出战载具")}</h3>
        <div className="wt-battle-table-wrap">
          <table className="wt-battle-combat">
            <thead>
              <tr>
                <th scope="col">{t("载具")}</th>
                <th scope="col">{t("击毁")}</th>
                <th scope="col">重伤</th>
                <th scope="col">{t("死亡")}</th>
              </tr>
            </thead>
            <tbody>
              {battle.playedVehicles.map((id) => {
                const unit = facts.get(id),
                  combat = battle.vehicleCombat?.find((row) => row.id === id);
                return (
                  <tr key={id}>
                    <th scope="row">
                      <span className="wt-battle-combat-unit">
                        {unit && <VehicleThumbnail unit={unit} />}
                        <span>{name(id)}</span>
                      </span>
                    </th>
                    <td>{number(combat?.kills)}</td>
                    <td>{number(combat?.criticalHits)}</td>
                    <td>{number(combat?.deaths)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="wt-battle-combat-total">
          {battleCombatTotals(battle).map((value, index) =>
            value === null ? null : (
              <span key={index}>
                {[t("击毁"), t("死亡"), t("助攻"), t("占点")][index]} {number(value)}
              </span>
            ),
          )}
        </p>
      </section>
      <section>
        <h3>收益明细</h3>
        <div className="wt-battle-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("项目")}</th>
                <th scope="col">次数</th>
                <th scope="col">{t("银狮")}</th>
                <th scope="col">{t("研发点")}</th>
              </tr>
            </thead>
            <tbody>
              {battleSettlementRows(battle).map((row) => (
                <tr
                  key={row.id}
                  data-expense={
                    (row.silver !== null && row.silver < 0) ||
                    (row.research !== null && row.research < 0) ||
                    undefined
                  }
                >
                  <th scope="row">{row.label}</th>
                  <td>{row.count ?? ""}</td>
                  <td>{row.silver !== null && <Silver value={row.silver} />}</td>
                  <td>
                    {row.research !== null && (
                      <ResearchPoints>{number(row.research)}</ResearchPoints>
                    )}
                  </td>
                </tr>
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
            <h3>{kind === "vehicle" ? t("载具研发") : t("配件研发")}</h3>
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
                  <div
                    className="wt-battle-research-row"
                    key={`${row.id}:${row.modificationId}:${index}`}
                  >
                    {unit ? (
                      <VehicleTile
                        unit={unit}
                        country={unit.country}
                        showAcquisition={false}
                        showCaption={false}
                        showResearchProgress={false}
                      />
                    ) : (
                      <p>载具资料未收录</p>
                    )}
                    {kind === "modification" && (
                      <p title={mod?.name || "配件资料未收录"}>
                        {image && <img src={image} width={40} height={32} alt="" />}
                        <span>{mod?.name || "配件资料未收录"}</span>
                      </p>
                    )}
                    {row.rp !== null && <ResearchPoints>+{number(row.rp)}</ResearchPoints>}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null;
      })}
      <BattleBoosters ids={battle.boosters} />
    </div>
  );
}
