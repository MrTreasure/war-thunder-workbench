import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "./Modal";
import { useAccountWorkspace } from "./workspace-context";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import type { Valuation } from "./AccountValuation";
import {
  readValuationMembership,
  joinValuationBoard,
  valuationBoardAmount,
  type NicknameMode,
} from "./valuation-leaderboard-api";
import "./valuation-leaderboard.css";

const message = (e: unknown) => (e instanceof Error ? e.message : "排行榜暂不可用，请重试。");

function maskedNickname(nickname: string) {
  const chars = Array.from(nickname.trim()).slice(0, 80);
  if (!chars.length) return "玩家";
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
    ? "登录后可加入排行榜"
    : !workspace
      ? "请先开启我的工作台并绑定游戏账号"
      : !workspace.ready
        ? workspace.error || "正在读取账号绑定信息"
        : !workspace.binding
          ? "请先绑定当前游戏账号"
          : !bound
            ? "仅本人当前绑定的游戏账号可加入排行榜"
            : !eligible
              ? "请同步车库并重新估值"
              : disabled
                ? disabledReason || "当前估值暂不可提交"
                : loading
                  ? "正在读取入榜状态"
                  : busy
                    ? "正在提交排行榜记录"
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
