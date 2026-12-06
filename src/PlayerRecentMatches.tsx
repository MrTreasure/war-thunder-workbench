import { replayText } from "./replay-ui-language";
import { useLocale } from "./i18n/react";
import { useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { GameTabs } from "./components/GameTabs";
import { ReplayMapLink } from "./components/ReplayMapLink";
import { replayRelationsEnabled } from "./RecentReplayRelations";
import { PaidReplayEncounters } from "./PaidReplayEncounters";
import { StatsError, statsModeNames, type PlayerProfile } from "./player-stats-api";
import {
  readRecentMatches,
  recentMatchDuration,
  recentReplayUrl,
  type RecentMatches,
  type RecentMatchMode,
} from "./player-recent-matches-api";
import "./player-recent-matches.css";

const matchTime = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : replayText("未知");
function errorText(error: unknown) {
  if (error instanceof StatsError && error.code === "REPLAY_AUTH_REQUIRED")
    return replayText("录像暂不可用，请稍后重试。");
  if (error instanceof TypeError) return replayText("对局服务连接失败，请稍后重试。");
  if (error instanceof DOMException && error.name === "TimeoutError")
    return replayText("读取对局超时，请稍后重试。");
  return error instanceof Error ? error.message : replayText("最近战绩读取失败，请重试。");
}

function canUsePreviousPage(error: unknown) {
  if (error instanceof StatsError) {
    return ["REPLAY_AUTH_REQUIRED", "REPLAY_AUTH_CHALLENGE", "REPLAY_NETWORK", "REPLAY_UPSTREAM",
      "REPLAY_LIMITED", "PUBLIC_DATA_BUSY"].includes(error.code);
  }
  return error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError");
}
function RecentMatchesLoading() {
  return (
    <output className="wt-recent-loading" aria-live="polite">
      <div className="wt-recent-loading-label">
        <span className="wt-recent-loading-spinner" aria-hidden="true" />
        <span>{replayText("正在读取最近对局")}</span>
      </div>
      <div className="wt-recent-loading-placeholder" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="wt-recent-loading-row" key={index}>
            <div>
              <span className="wt-recent-skeleton wt-recent-skeleton-title" />
              <span className="wt-recent-skeleton wt-recent-skeleton-meta" />
            </div>
            <span className="wt-recent-skeleton wt-recent-skeleton-action" />
          </div>
        ))}
      </div>
    </output>
  );
}
export function PlayerRecentMatches({ profile }: { profile: PlayerProfile }) {
  useLocale();
  const search = useSearch({ from: "/_workbench/stats" });
  const restoring = search.view === "recent" && search.uid === profile.uid;
  const [query, setQuery] = useState<{ mode: RecentMatchMode; page: number; retry: number }>({
    mode: (restoring && search.recentMode) || "all",
    page: (restoring && search.recentPage) || 1,
    retry: 0,
  });
  const pageKey = `${profile.snapshotId}:${query.mode}:${query.page}`;
  const key = `${pageKey}:${query.retry}`;
  const pages = useRef(new Map<string, RecentMatches>());
  const [state, setState] = useState<{ key: string; data: RecentMatches | null; error: string }>({
    key: "",
    data: null,
    error: "",
  });
  useEffect(() => {
    if (profile.localOnly) return;
    const controller = new AbortController();
    void readRecentMatches(
      profile.snapshotId,
      profile.uid,
      query.page,
      query.mode,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        pages.current.set(pageKey, data);
        if (pages.current.size > 20) {
          const first = pages.current.keys().next().value;
          if (first) pages.current.delete(first);
        }
        setState({ key, data, error: "" });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const cached = canUsePreviousPage(error) ? pages.current.get(pageKey) : undefined;
        setState({ key, data: cached ? { ...cached, status: "stale" } : null, error: errorText(error) });
      });
    return () => controller.abort();
  }, [key, pageKey, profile.snapshotId, profile.uid, profile.localOnly, query.page, query.mode]);
  const current = state.key === key ? state : null;
  const loading = !current && !profile.localOnly;
  const data = current?.data;
  if (profile.localOnly)
    return <p className="wt-record-empty">{replayText("此记录来自本机缓存，请先刷新玩家资料后查看最近战绩。")}</p>;
  return (
    <section className="wt-record-panel wt-recent-matches" aria-label={replayText("最近战绩")}>
      <div className="wt-recent-toolbar">
        <GameTabs
          id="recent-match-mode"
          panelId="recent-match-data"
          label={replayText("最近对局模式")}
          value={query.mode}
          items={[
            { value: "all", label: replayText("全部模式") },
            { value: "ab", label: replayText("街机") },
            { value: "rb", label: replayText("历史") },
            { value: "sb", label: replayText("全真") },
          ]}
          onValueChange={(value) => {
            setQuery((q) => ({ ...q, mode: value as RecentMatchMode, page: 1 }));
          }}
        />
        <button
          type="button"
          className="quiet-button"
          disabled={loading}
          onClick={() => setQuery((q) => ({ ...q, retry: q.retry + 1 }))}
        >
          {replayText("刷新列表")}</button>
      </div>
      {data && (data.total !== null || data.status === "stale") && (
        <p className="wt-recent-note">
          {data.total === null ? "" : `共 ${data.total} 场`}
          {data.status === "stale" ? `${data.total === null ? "" : " · "}缓存记录` : ""}
        </p>
      )}
      {replayRelationsEnabled && (
        <PaidReplayEncounters
          key={profile.snapshotId}
          snapshot={profile.snapshotId}
          timeLabel={matchTime}
        />
      )}
      <div
        id="recent-match-data"
        role="tabpanel"
        aria-labelledby={`recent-match-mode-${query.mode}-tab`}
        aria-busy={loading}
      >
        {current?.error && (
          <div className="wt-recent-error">
            <output>{data ? replayText("列表更新失败，正在显示上次成功读取的对局。") : current.error}</output>
            {!data && <a className="wt-recent-text-button" href="https://warthunder.com/en/tournament/replay/" target="_blank" rel="noreferrer">{replayText("打开官方录像目录 ↗")}</a>}
          </div>
        )}
        {loading ? (
          <RecentMatchesLoading />
        ) : data?.items.length ? (
          <ul className="wt-recent-list">
            {data.items.map((item) => {
              const url = item.isCompleted ? recentReplayUrl(item.replayUrl) : null;
              const duration = recentMatchDuration(item);
              return (
                <li key={item.roomId}>
                  <div className="wt-recent-identity">
                    <strong className="wt-recent-mission-title">
                      {item.title || replayText("地图名称待核验")}
                    </strong>
                    <span>
                      {matchTime(item.startAt)} · {statsModeNames[item.mode] || replayText("模式待核验")} ·{" "}
                      {item.isCompleted ? replayText("已结束") : replayText("尚未结束")}
                      {duration && <> {replayText("· 时长")}<time dateTime={duration.iso}>{duration.label}</time></>}
                    </span>
                  </div>
                  <div className="wt-recent-row-actions">
                    <ReplayMapLink match={item} statsReturn={{
                      view: "recent",
                      snapshot: profile.snapshotId,
                      uid: profile.uid,
                      recentMode: query.mode,
                      recentPage: query.page,
                    }} />
                    {url && (
                      <a href={url} className="wt-recent-text-button" rel="noreferrer" target="_blank">
                        {replayText("官方录像 ↗")}</a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : data ? (
          <p className="wt-record-empty">{replayText("此模式暂无对局。")}</p>
        ) : null}
        <nav className="wt-recent-pages" aria-label={replayText("最近战绩分页")}>
          <button
            type="button"
            className="quiet-button"
            disabled={loading || query.page <= 1}
            onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
          >
            {replayText("上一页")}</button>
          <span>{replayText("第")}{query.page} {replayText("页")}</span>
          <button
            type="button"
            className="quiet-button"
            disabled={loading || query.page >= 100 || !data?.hasMore}
            onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
          >
            {replayText("下一页")}</button>
        </nav>
      </div>
    </section>
  );
}
