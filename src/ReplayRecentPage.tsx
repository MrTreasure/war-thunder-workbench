import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { GameButton } from "./components/GameButton";
import { LoadingStatus } from "./components/LoadingStatus";
import { isReplayRoomId, ReplayMapLink } from "./components/ReplayMapLink";
import { recentMatchDuration, type RecentMatches } from "./player-recent-matches-api";
import { StatsError, statsModeNames, statsRequest } from "./player-stats-api";
import { replayLocale, replayText } from "./replay-ui-language";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import "./player-recent-matches.css";
import "./replay-recent-page.css";

const maxPage = 100;
const matchDate = () => new Intl.DateTimeFormat(replayLocale(), {
  timeZone: "Asia/Shanghai",
  dateStyle: "medium",
  timeStyle: "short",
});

type Failure = { page: number; kind: "login" | "unbound" | "error"; text: string };

function replayFailure(page: number, error: unknown): Failure {
  if (error instanceof StatsError) {
    if (error.code === "LOGIN_REQUIRED" || error.code === "LOGIN_EXPIRED")
      return { page, kind: "login", text: replayText("请重新登录后查询最近对局。") };
    if (error.code === "GAME_BINDING_REQUIRED")
      return { page, kind: "unbound", text: replayText("当前尚未绑定游戏账号。") };
    if (error.code === "REPLAY_AUTH_REQUIRED" || error.code === "REPLAY_AUTH_CHALLENGE")
      return { page, kind: "error", text: replayText("官方录像暂不可用，请稍后重试。") };
  }
  const text =
    error instanceof TypeError
      ? "无法连接对局服务，请稍后重试。"
      : error instanceof DOMException && error.name === "TimeoutError"
        ? "读取对局超时，请重试。"
        : error instanceof Error
          ? error.message
          : "最近对局读取失败，请重试。";
  return { page, kind: "error", text: replayText(text) };
}

export function ReplayRecentPage() {
  const { user, identityVersion, initializing, busy, login } = useWorkbenchAccount();
  return (
    <main className="wt-replay-recent-page" aria-labelledby="replay-recent-title">
      <header>
        <h2 id="replay-recent-title">{replayText("地图回放")}</h2>
        <p>{replayText("查询已绑定游戏账号的最近对局。已结束的对局可打开地图回放。")}</p>
      </header>
      {initializing ? (
        <LoadingStatus label={replayText("正在读取登录状态…")} inline />
      ) : user?.id ? (
        <BoundReplayRecent key={`${user.id}:${identityVersion}`} />
      ) : (
        <section className="wt-replay-recent-panel" aria-label={replayText("登录后查询")}>
          <p>{replayText("请先登录工作台，再查询已绑定账号的对局。")}</p>
          <GameButton tone="primary" busy={busy} onClick={() => void login()}>
            {replayText("登录工作台")}
          </GameButton>
        </section>
      )}
    </main>
  );
}

function BoundReplayRecent() {
  const { busy, login } = useWorkbenchAccount();
  const [data, setData] = useState<RecentMatches | null>(null);
  const [pendingPage, setPendingPage] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function query(page: number) {
    if (request.current || page < 1 || page > maxPage) return;
    const controller = new AbortController();
    request.current = controller;
    setPendingPage(page);
    setFailure(null);
    try {
      const result = await statsRequest<RecentMatches>(
        `recent-matches/account/recent-matches?page=${page}&mode=all&lang=${replayLocale()}`,
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (
        result?.schemaVersion !== 1 ||
        result.page !== page ||
        typeof result.hasMore !== "boolean" ||
        !Array.isArray(result.items) ||
        result.items.length > 20 ||
        result.items.some(
          (item) =>
            !isReplayRoomId(item?.roomId) ||
            typeof item.isCompleted !== "boolean" ||
            typeof item.title !== "string" ||
            typeof item.mode !== "string" ||
            (item.startAt !== null && typeof item.startAt !== "string"),
        )
      )
        throw Error("对局列表数据不完整，请重试。");
      setData(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      const nextFailure = replayFailure(page, error);
      if (nextFailure.kind !== "error") setData(null);
      setFailure(nextFailure);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPendingPage(null);
      }
    }
  }

  const loading = pendingPage !== null;
  const page = data?.page ?? 1;
  const timeFormat = matchDate();
  return (
    <section className="wt-replay-recent-panel" aria-labelledby="replay-recent-matches-title">
      <div className="wt-recent-toolbar">
        <h3 id="replay-recent-matches-title">{replayText("最近对局")}</h3>
        {failure?.kind === "login" ? (
          <GameButton tone="primary" busy={busy} onClick={() => void login()}>
            {replayText("重新登录")}
          </GameButton>
        ) : (
          <GameButton
            tone="primary"
            busy={loading}
            onClick={() => void query(failure?.page ?? page)}
          >
            {replayText(failure?.kind === "error" ? "重试" : data ? "刷新列表" : "查询最近对局")}
          </GameButton>
        )}
      </div>
      {loading && <LoadingStatus label={replayText("正在读取第 {0} 页…", pendingPage)} inline />}
      {failure && (
        <div>
          <p role="alert">{failure.text}</p>
          {failure.kind === "unbound" && (
            <Link className="wt-recent-text-button" to="/stats" preload={false}>
              {replayText("前往战绩查询绑定游戏账号")}
            </Link>
          )}
        </div>
      )}
      <div aria-busy={loading}>
        {!data && !loading && !failure && <p>{replayText("查询全部模式的最近对局。")}</p>}
        {data && (
          <>
            {data.status === "stale" && <p>{replayText("暂时显示上次查询的对局。")}</p>}
            {data.items.length ? (
              <ul className="wt-recent-list">
                {data.items.map((match) => {
                  const start = match.startAt ? Date.parse(match.startAt) : NaN;
                  const duration = recentMatchDuration(match);
                  return (
                    <li key={match.roomId}>
                      <div className="wt-recent-identity">
                        <strong className="wt-recent-mission-title">
                          {match.title || replayText("地图名称待核验")}
                        </strong>
                        <span>
                          {Number.isFinite(start) ? (
                            <time dateTime={match.startAt ?? undefined}>
                              {timeFormat.format(start)} ({replayText("北京时间")})
                            </time>
                          ) : (
                            replayText("时间未知")
                          )}{" "}
                          · {statsModeNames[match.mode] || replayText("模式待核验")} ·{" "}
                          {replayText(match.isCompleted ? "已结束" : "尚未结束")}
                          {duration && <> · {replayText("时长")} <time dateTime={duration.iso}>{duration.label}</time></>}
                        </span>
                      </div>
                      <ReplayMapLink match={match} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <output className="wt-replay-recent-empty">
                {replayText(page === 1 ? "暂无最近对局。" : "本页暂无对局。")}
              </output>
            )}
            <nav className="wt-recent-pages" aria-label={replayText("地图回放对局分页")}>
              <GameButton disabled={loading || page <= 1} onClick={() => void query(page - 1)}>
                {replayText("上一页")}
              </GameButton>
              <span aria-live="polite">{replayText("第 {0} 页", page)}</span>
              <GameButton
                disabled={loading || page >= maxPage || !data.hasMore}
                onClick={() => void query(page + 1)}
              >
                {replayText("下一页")}
              </GameButton>
            </nav>
          </>
        )}
      </div>
    </section>
  );
}
