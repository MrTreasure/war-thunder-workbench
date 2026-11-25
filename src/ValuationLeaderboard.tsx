import { t, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "./Modal";
import { GameSelect } from "./components/GameSelect";
import { VehicleTile } from "./VehicleTile";
import { useVehicleCatalog } from "./vehicle-catalog";
import { useAccountWorkspace } from "./workspace-context";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { RelativeTime } from "./RelativeTime";
import type { Valuation } from "./AccountValuation";
import {
  inventoryGroups,
  readValuationBoard,
  readValuationPublication,
  readValuationMembership,
  joinValuationBoard,
  valuationBoardAmount,
  type NicknameMode,
  type ValuationPublication,
  type ValuationBoard,
} from "./valuation-leaderboard-api";
import "./valuation-leaderboard.css";

const message = (e: unknown) =>
  e instanceof Error ? localize(e.message) : t("排行榜暂不可用，请重试。");

function maskedNickname(nickname: string) {
  const chars = Array.from(nickname.trim()).slice(0, 80);
  if (!chars.length) return t("玩家");
  if (chars.length === 1) return "*";
  if (chars.length <= 4) return chars[0] + "*".repeat(chars.length - 1);
  return chars.slice(0, 2).join("") + "*".repeat(Math.min(chars.length - 3, 8)) + chars.at(-1);
}

export function ValuationLeaderboardJoin({
  valuation,
  disabled,
  disabledReason,
  openBoard,
}: {
  valuation: Valuation;
  disabled: boolean;
  disabledReason?: string;
  openBoard: () => void;
}) {
  useLocale();
  const workspace = useAccountWorkspace();
  const { session } = useWorkbenchAccount();
  const bound =
    !!session?.user?.id &&
    workspace?.userId === session.user.id &&
    workspace?.binding?.uid === valuation.player.uid;
  const eligible = bound && workspace?.ready === true && valuation.ownership?.verified === true;
  const [membership, setMembership] = useState<{
    key: string;
    joined: boolean;
    error: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [mode, setMode] = useState<NicknameMode>("masked");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const active = useRef<AbortController | null>(null);
  const membershipKey = `${session?.user?.id}:${valuation.player.uid}:${attempt}`;
  const joined = membership?.key === membershipKey && membership.joined;
  const loading = eligible && membership?.key !== membershipKey;
  const membershipError = membership?.key === membershipKey ? membership.error : "";
  const reasonId = useId();
  const reason = !session?.user?.id
    ? t("登录后可加入排行榜")
    : !workspace
      ? t("请先开启我的工作台并绑定游戏账号")
      : !workspace.ready
        ? workspace.error || t("正在读取账号绑定信息")
        : !workspace.binding
          ? t("请先绑定当前游戏账号")
          : !bound
            ? t("仅本人当前绑定的游戏账号可加入排行榜")
            : !eligible
              ? t("请同步车库并重新估值")
              : disabled
                ? disabledReason || t("当前估值暂不可提交")
                : loading
                  ? t("正在读取入榜状态")
                  : busy
                    ? t("正在提交排行榜记录")
                    : "";

  useEffect(() => {
    if (!eligible) return;
    const c = new AbortController();
    void readValuationMembership(c.signal)
      .then((value) => {
        if (!c.signal.aborted)
          setMembership({ key: membershipKey, joined: !!value.entry, error: "" });
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setMembership({ key: membershipKey, joined: false, error: message(e) });
      });
    return () => c.abort();
  }, [eligible, membershipKey]);
  useEffect(() => () => active.current?.abort(), []);
  async function submit() {
    if (active.current || !eligible || disabled) return;
    const c = new AbortController();
    active.current = c;
    setBusy(true);
    setError("");
    try {
      await joinValuationBoard(valuation.id, mode, c.signal);
      if (!c.signal.aborted) {
        setMembership({ key: membershipKey, joined: true, error: "" });
        setConfirm(false);
        openBoard();
      }
    } catch (e) {
      if (!c.signal.aborted) setError(message(e));
    } finally {
      if (active.current === c) active.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="wt-valuation-join">
      <button
        type="button"
        className="wt-game-red-button"
        disabled={disabled || !eligible || loading || busy}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          if (membershipError) {
            setAttempt((n) => n + 1);
            return;
          }
          setMode("masked");
          setConfirm(true);
        }}
      >
        {loading
          ? t("读取入榜状态…")
          : membershipError && !confirm
            ? t("重试读取状态")
            : joined
              ? t("更新排行榜")
              : t("加入排行榜")}
      </button>
      {reason && (
        <small id={reasonId} className="wt-valuation-disabled-reason">
          {reason}
        </small>
      )}
      {(error || membershipError) && !confirm && (
        <small role="alert">{error || membershipError}</small>
      )}
      {confirm && (
        <Modal
          title={joined ? t("更新估值排行榜") : t("加入估值排行榜")}
          close={() => {
            if (!busy) setConfirm(false);
          }}
          className="wt-valuation-join-dialog"
          closeDisabled={busy}
        >
          <div className="wt-valuation-join-content" aria-busy={busy}>
            <section className="wt-valuation-join-preview" aria-label={t("入榜预览")}>
              <span>{t("入榜估值")}</span>
              <strong>{valuationBoardAmount(valuation.scenarios.normal.knownCents)}</strong>
              <p>
                {mode === "masked"
                  ? maskedNickname(valuation.player.nickname)
                  : valuation.player.nickname}
              </p>
            </section>
            <fieldset className="wt-valuation-nickname-options" disabled={busy}>
              <legend>{t("昵称展示方式")}</legend>
              {(["masked", "full"] as const).map((option) => (
                <label
                  key={option}
                  className={mode === option ? "is-selected" : ""}
                  aria-label={option === "masked" ? t("打码展示昵称") : t("完整展示昵称")}
                >
                  <input
                    type="radio"
                    name={reasonId + "-nickname"}
                    checked={mode === option}
                    onChange={() => setMode(option)}
                  />
                  <span>
                    <strong>{option === "masked" ? t("打码展示") : t("完整展示")}</strong>
                    <small>
                      {option === "masked"
                        ? maskedNickname(valuation.player.nickname)
                        : valuation.player.nickname}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="wt-valuation-join-note">
              {t("确认后公开估值、普通载具数量，以及金鹰、礼包、GJN 和特殊载具清单。")}
            </p>
            <p className="wt-valuation-join-note">
              {t(
                "保留历史最高估值；昵称设置同步应用于历史入榜记录。前五名展示游戏头像和头像框，即使昵称已打码。",
              )}
            </p>
            {error && (
              <p role="alert" className="wt-record-error">
                {error}
              </p>
            )}
          </div>
          <footer className="wt-valuation-join-actions">
            <button className="quiet-button" disabled={busy} onClick={() => setConfirm(false)}>
              {t("取消")}
            </button>
            <button
              className="wt-game-red-button"
              disabled={busy || disabled || !eligible}
              onClick={() => void submit()}
            >
              {busy ? t("正在提交…") : joined ? t("确认更新") : t("确认加入")}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}

function PublicationDetails({ id, close }: { id: string; close: () => void }) {
  useLocale();
  const [value, setValue] = useState<ValuationPublication | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [group, setGroup] = useState("all"),
    [country, setCountry] = useState("all"),
    [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const c = new AbortController();
    void readValuationPublication(id, c.signal)
      .then((v) => {
        if (!c.signal.aborted) setValue(v);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(message(e));
      });
    return () => c.abort();
  }, [id, attempt]);
  const vehicles = value?.vehicles ?? [];
  const facts = useVehicleCatalog(vehicles.map((v) => statsCountryId(v.country)));
  const countries = [...new Set(vehicles.map((v) => statsCountryId(v.country)))];
  const filtered = vehicles.filter(
    (v) =>
      (group === "all" || group === v.group) &&
      (country === "all" || statsCountryId(v.country) === country) &&
      (!search.trim() ||
        [v.id, v.name, facts.get(v.id)?.name].some((s) =>
          s?.toLowerCase().includes(search.trim().toLowerCase()),
        )),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 24)),
    currentPage = Math.min(page, pages);
  return (
    <Modal
      title={value ? t("{0} · 估值排行详情", [value.nickname]) : t("估值排行详情")}
      close={close}
      className="wt-valuation-board-dialog"
    >
      {error && (
        <p role="alert">
          {error} <button onClick={() => setAttempt((n) => n + 1)}>{t("重试")}</button>
        </p>
      )}
      {!value && !error && <output>{t("正在读取公开载具清单…")}</output>}
      {value && (
        <>
          <header className="wt-valuation-board-summary">
            <strong>{valuationBoardAmount(value.scoreCents)}</strong>
            <span>{t("正常价值")}</span>
            <span>{t("普通研发载具 {0} 辆", [value.normalCount])}</span>
            <span>
              {t("计算于")}
              <RelativeTime value={value.calculatedAt} />
            </span>
          </header>
          <div className="wt-valuation-board-filters">
            <GameSelect
              aria-label={t("排行载具分类")}
              value={group}
              onValueChange={(v) => {
                setGroup(v);
                setPage(1);
              }}
            >
              <option value="all">{t("全部分类")}</option>
              {Object.entries(inventoryGroups).map(([k, name]) => (
                <option key={k} value={k}>
                  {localize(name)}（{value.counts[k as keyof typeof inventoryGroups]}）
                </option>
              ))}
            </GameSelect>
            <GameSelect
              aria-label={t("排行载具国家")}
              value={country}
              onValueChange={(v) => {
                setCountry(v);
                setPage(1);
              }}
            >
              <option value="all">{t("全部国家")}</option>
              {countries.map((id) => (
                <option key={id} value={id}>
                  {localize(statsCountryLabel(id))}
                </option>
              ))}
            </GameSelect>
            <input
              aria-label={t("搜索排行载具")}
              placeholder={t("搜索载具")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="wt-valuation-board-vehicles">
            {filtered.slice((currentPage - 1) * 24, currentPage * 24).map((v) => (
              <div key={v.id}>
                <VehicleTile
                  unit={v}
                  country={statsCountryId(v.country)}
                  countryLabel={localize(statsCountryLabel(v.country ?? ""))}
                  owned
                  showPackPrice={false}
                  href={`https://wiki.warthunder.com/unit/${encodeURIComponent(v.id)}`}
                />
                <small>{localize(inventoryGroups[v.group])}</small>
              </div>
            ))}
          </div>
          {!filtered.length && <p>{t("暂无符合条件的载具。")}</p>}
          {pages > 1 && (
            <div className="wt-valuation-board-actions">
              <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>
                {t("上一页")}
              </button>
              <span>
                {currentPage} / {pages}
              </span>
              <button disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>
                {t("下一页")}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export function ValuationLeaderboardContent() {
  useLocale();
  const [offset, setOffset] = useState(0),
    [attempt, setAttempt] = useState(0);
  const requestKey = `${offset}:${attempt}`;
  const [result, setResult] = useState<{
    key: string;
    board: ValuationBoard | null;
    error: string;
  } | null>(null);
  const board = result?.key === requestKey ? result.board : null;
  const error = result?.key === requestKey ? result.error : "";
  const busy = result?.key !== requestKey;
  const [selected, setSelected] = useState("");
  const { session } = useWorkbenchAccount();
  const ownKey = `${session?.user?.id || "guest"}:${attempt}`;
  const [ownResult, setOwnResult] = useState<{
    key: string;
    entry: import("./valuation-leaderboard-api").RankedValuation | null;
    error: string;
  } | null>(null);
  const own = ownResult?.key === ownKey ? ownResult : null;
  useEffect(() => {
    if (!session?.user?.id) return;
    const c = new AbortController();
    void readValuationMembership(c.signal)
      .then(({ entry }) => {
        if (!c.signal.aborted) setOwnResult({ key: ownKey, entry, error: "" });
      })
      .catch((e) => {
        if (!c.signal.aborted) setOwnResult({ key: ownKey, entry: null, error: message(e) });
      });
    return () => c.abort();
  }, [session?.user?.id, ownKey]);

  useEffect(() => {
    const c = new AbortController();
    void readValuationBoard(offset, c.signal)
      .then((v) => {
        if (!c.signal.aborted) setResult({ key: requestKey, board: v, error: "" });
      })
      .catch((e) => {
        if (!c.signal.aborted) setResult({ key: requestKey, board: null, error: message(e) });
      });
    return () => c.abort();
  }, [offset, requestKey]);
  return (
    <section className="wt-valuation-board-content" aria-label={t("估值排行榜")}>
      <div className="wt-valuation-board-summary">
        <span>{t("前 100 名 · 按最高正常价值排名")}</span>
        <button className="wt-record-link" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>
          {t("刷新榜单")}
        </button>
      </div>
      <section className="wt-valuation-own-position" aria-label={t("我的排行")}>
        <span>{t("我的排名")}</span>
        {!session?.user?.id ? (
          <span>{t("登录后可查看")}</span>
        ) : !own ? (
          <output>{t("正在读取…")}</output>
        ) : own.error ? (
          <span role="alert">
            {own.error} <button onClick={() => setAttempt((n) => n + 1)}>{t("重试")}</button>
          </span>
        ) : own.entry ? (
          <>
            <strong>{t("第 {0} 名", [own.entry.rank])}</strong>
            <span>{own.entry.publication.nickname}</span>
            <b>{valuationBoardAmount(own.entry.publication.scoreCents)}</b>
            <button
              className="wt-record-link"
              onClick={() => setSelected(own.entry!.publication.id)}
            >
              {t("查看详情")}
            </button>
          </>
        ) : (
          <span>{t("未入榜")}</span>
        )}
      </section>
      {busy && <output>{t("正在读取估值排行…")}</output>}
      {error && (
        <p role="alert">
          {error} <button onClick={() => setAttempt((n) => n + 1)}>{t("重试")}</button>
        </p>
      )}
      {board &&
        (board.items.length ? (
          <>
            <div className="wt-valuation-rank-heading" aria-hidden="true">
              <span>{t("名次")}</span>
              <span>{t("玩家 / 载具数量")}</span>
              <span>{t("正常价值")}</span>
              <span />
            </div>
            <ol className="wt-valuation-rank-list" start={offset + 1}>
              {board.items.map(({ rank, publication: p }) => (
                <li key={p.id} data-podium={rank <= 3 || undefined}>
                  <span className="wt-valuation-place">{rank}</span>
                  <div className="wt-valuation-rank-player">
                    <strong>{p.nickname}</strong>
                    <dl className="wt-valuation-rank-inventory">
                      <div>
                        <dt>{t("普通研发")}</dt>
                        <dd>{p.normalCount}</dd>
                      </div>
                      {Object.entries(inventoryGroups).map(([id, label]) => (
                        <div key={id}>
                          <dt>{localize(label.replace("载具", ""))}</dt>
                          <dd>{p.counts[id as keyof typeof inventoryGroups]}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <b className="wt-valuation-rank-score">{valuationBoardAmount(p.scoreCents)}</b>
                  <button className="wt-record-link" onClick={() => setSelected(p.id)}>
                    {t("查看详情")}
                  </button>
                </li>
              ))}
            </ol>
            {(offset > 0 || board.hasMore) && (
              <nav className="wt-valuation-board-actions" aria-label={t("估值排行榜分页")}>
                <button
                  disabled={!offset || busy}
                  onClick={() => setOffset(Math.max(0, offset - 20))}
                >
                  {t("上一页")}
                </button>
                <span>
                  {offset / 20 + 1}
                  {t("/ 最多 5 页")}
                </span>
                <button
                  disabled={!board.hasMore || busy || board.nextOffset >= 100}
                  onClick={() => setOffset(board.nextOffset)}
                >
                  {t("下一页")}
                </button>
              </nav>
            )}
          </>
        ) : (
          <div className="wt-valuation-board-empty">
            <strong>{t("暂无入榜记录")}</strong>
            <p>{t("在本人账号估值中加入排行榜。")}</p>
            {offset > 0 && (
              <button className="wt-record-link" onClick={() => setOffset(0)}>
                {t("返回榜首")}
              </button>
            )}
          </div>
        ))}
      {selected && (
        <PublicationDetails key={selected} id={selected} close={() => setSelected("")} />
      )}
    </section>
  );
}

export function ValuationLeaderboard({ close }: { close: () => void }) {
  useLocale();
  return (
    <Modal title={t("估值排行")} close={close} className="wt-valuation-board-dialog">
      <ValuationLeaderboardContent />
    </Modal>
  );
}
