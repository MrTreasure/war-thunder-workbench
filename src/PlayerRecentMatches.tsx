import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { PlayerAvatar } from "./PlayerAvatar";
import { GameTabs } from "./components/GameTabs";
import { RelativeTime } from "./RelativeTime";
import { ReplayRoster, replayRelationsEnabled } from "./RecentReplayRelations";
import { PaidReplayEncounters } from "./PaidReplayEncounters";
import { StatsError, statsModeNames, statsNumber, type PlayerProfile } from "./player-stats-api";
import {
  readRecentMatches,
  readRecentMatchDetails,
  recentReplayUrl,
  type RecentMatch,
  type RecentMatches,
  type RecentMatchDetails,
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
    : "未知";
function errorText(error: unknown) {
  if (error instanceof StatsError && error.code === "REPLAY_AUTH_REQUIRED")
    return "录像暂不可用，请稍后重试。";
  if (error instanceof TypeError) return "对局服务连接失败，请稍后重试。";
  if (error instanceof DOMException && error.name === "TimeoutError")
    return "读取对局超时，请稍后重试。";
  return error instanceof Error ? error.message : "最近战绩读取失败，请重试。";
}
function RecentMatchesLoading({ details = false }: { details?: boolean }) {
  return (
    <output
      className={`wt-recent-loading${details ? " wt-recent-loading-detail" : ""}`}
      aria-live="polite"
    >
      <div className="wt-recent-loading-label">
        <span className="wt-recent-loading-spinner" aria-hidden="true" />
        <span>{details ? t("正在读取对局统计") : t("正在读取最近对局")}</span>
      </div>
      <div className="wt-recent-loading-placeholder" aria-hidden="true">
        {details ? (
          <div className="wt-recent-loading-scoreboard">
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index}>
                <span className="wt-recent-skeleton" />
                <span className="wt-recent-skeleton" />
              </div>
            ))}
          </div>
        ) : (
          Array.from({ length: 5 }, (_, index) => (
            <div className="wt-recent-loading-row" key={index}>
              <div>
                <span className="wt-recent-skeleton wt-recent-skeleton-title" />
                <span className="wt-recent-skeleton wt-recent-skeleton-meta" />
              </div>
              <span className="wt-recent-skeleton wt-recent-skeleton-action" />
            </div>
          ))
        )}
      </div>
    </output>
  );
}
export function PlayerRecentMatches({ profile }: { profile: PlayerProfile }) {
  useLocale();
  const [query, setQuery] = useState<{ mode: RecentMatchMode; page: number; retry: number }>({
    mode: "all",
    page: 1,
    retry: 0,
  });
  const key = `${profile.snapshotId}:${query.mode}:${query.page}:${query.retry}`;
  const [state, setState] = useState<{ key: string; data: RecentMatches | null; error: string }>({
    key: "",
    data: null,
    error: "",
  });
  const [selected, setSelected] = useState<RecentMatch | null>(null);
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
        if (!controller.signal.aborted) setState({ key, data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, data: null, error: errorText(error) });
      });
    return () => controller.abort();
  }, [key, profile.snapshotId, profile.uid, profile.localOnly, query.page, query.mode]);
  const current = state.key === key ? state : null;
  const loading = !current && !profile.localOnly;
  const data = current?.data;
  if (profile.localOnly)
    return (
      <p className="wt-record-empty">{t("此记录来自本机缓存，请先刷新玩家资料后查看最近战绩。")}</p>
    );
  return (
    <section className="wt-record-panel wt-recent-matches" aria-label={t("最近战绩")}>
      <div className="wt-recent-toolbar">
        <GameTabs
          id="recent-match-mode"
          panelId="recent-match-data"
          label={t("最近对局模式")}
          value={query.mode}
          items={[
            { value: "all", label: t("全部模式") },
            { value: "ab", label: t("街机") },
            { value: "rb", label: t("历史") },
            { value: "sb", label: t("全真") },
          ]}
          onValueChange={(value) => {
            setQuery((q) => ({ ...q, mode: value as RecentMatchMode, page: 1 }));
            setSelected(null);
          }}
        />
        <button
          type="button"
          className="quiet-button"
          disabled={loading}
          onClick={() => setQuery((q) => ({ ...q, retry: q.retry + 1 }))}
        >
          {t("刷新列表")}
        </button>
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
        {loading ? (
          <RecentMatchesLoading />
        ) : current?.error ? (
          <div className="wt-recent-error" role="alert">
            <p>{current.error}</p>
            <button
              type="button"
              className="quiet-button"
              onClick={() => setQuery((q) => ({ ...q, retry: q.retry + 1 }))}
            >
              {t("重试")}
            </button>
          </div>
        ) : data?.items.length ? (
          <ul className="wt-recent-list">
            {data.items.map((item) => (
              <li key={item.roomId}>
                <div className="wt-recent-identity">
                  <strong className="wt-recent-mission-title">
                    {item.title || t("地图名称待核验")}
                  </strong>
                  <span>
                    {matchTime(item.startAt)} · {statsModeNames[item.mode] || t("模式待核验")} ·{" "}
                    {item.isCompleted ? t("已结束") : t("尚未结束")}
                  </span>
                </div>
                <button
                  type="button"
                  className="wt-recent-text-button"
                  onClick={() => setSelected(item)}
                >
                  {t("查看详情")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wt-record-empty">{t("此模式暂无对局。")}</p>
        )}
        <nav className="wt-recent-pages" aria-label={t("最近战绩分页")}>
          <button
            type="button"
            className="quiet-button"
            disabled={loading || query.page <= 1}
            onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
          >
            {t("上一页")}
          </button>
          <span>
            {t("第")}
            {query.page} {t("页")}
          </span>
          <button
            type="button"
            className="quiet-button"
            disabled={loading || !data?.hasMore}
            onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
          >
            {t("下一页")}
          </button>
        </nav>
      </div>
      {selected && (
        <RecentMatchDetailsDialog
          key={selected.roomId}
          profile={profile}
          match={selected}
          close={() => setSelected(null)}
        />
      )}
    </section>
  );
}
function RecentMatchDetailsDialog({
  profile,
  match,
  close,
}: {
  profile: PlayerProfile;
  match: RecentMatch;
  close: () => void;
}) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    retry: number;
    data: RecentMatchDetails | null;
    error: string;
  }>({ retry: -1, data: null, error: "" });
  useEffect(() => {
    if (!match.isCompleted) return;
    const controller = new AbortController();
    void readRecentMatchDetails(profile.snapshotId, profile.uid, match.roomId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ retry, data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ retry, data: null, error: errorText(error) });
      });
    return () => controller.abort();
  }, [profile.snapshotId, profile.uid, match.roomId, match.isCompleted, retry]);
  const current = state.retry === retry ? state : null;
  const stats = current?.data?.stats;
  const url = recentReplayUrl(match.replayUrl);
  const metrics = [
    ["得分", stats?.score],
    ["空中击毁", stats?.kills],
    ["地面击毁", stats?.groundKills],
    ["舰艇击毁", stats?.navalKills],
    ["助攻", stats?.assists],
    ["死亡", stats?.deaths],
    ["占点", stats?.captureZone],
  ] as const;
  const extraMetrics = [
    ["伤害", stats?.awardDamage],
    ["规避导弹", stats?.missileEvades],
    ["拦截弹药", stats?.shellInterceptions],
  ] as const;
  return (
    <Modal title={match.title || t("对局详情")} close={close} className="wt-recent-details-modal">
      <div className="wt-recent-details-body">
        <div className="wt-recent-battle-meta">
          <span>{statsModeNames[match.mode] || t("模式待核验")}</span>
          <time>
            {matchTime(match.startAt)}—{matchTime(match.endAt)}
            {t("（北京时间）")}
          </time>
        </div>
        {replayRelationsEnabled && match.isCompleted && (
          <ReplayRoster snapshot={profile.snapshotId} room={match.roomId} />
        )}
        <div className="wt-recent-player-heading">
          <PlayerAvatar
            url={profile.avatar}
            name={profile.nickname}
            frameKey={profile.avatarFrameKey}
          />
          <div>
            <span className="wt-recent-note">{t("个人战斗统计")}</span>
            <strong>{profile.nickname}</strong>
          </div>
          {stats?.team != null && (
            <span className="wt-recent-team">
              {t("队伍")}
              {stats.team}
            </span>
          )}
        </div>
        {!match.isCompleted ? (
          <p className="wt-record-empty">{t("此对局尚未结束，最终统计暂不可用。")}</p>
        ) : !current ? (
          <RecentMatchesLoading details />
        ) : current.error ? (
          <div className="wt-recent-error" role="alert">
            <p>{current.error}</p>
            <button type="button" className="quiet-button" onClick={() => setRetry((v) => v + 1)}>
              {t("重试")}
            </button>
          </div>
        ) : (
          <>
            <section
              className="wt-recent-scoreboard-scroll"
              aria-label={t("个人战斗统计表，可横向滚动")}
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allows keyboard users to scroll the statistics table.
              tabIndex={0}
            >
              <table className="wt-recent-scoreboard">
                <thead>
                  <tr>
                    {metrics.map(([label]) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {metrics.map(([label, value]) => (
                      <td key={label}>{statsNumber(value)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </section>
            <dl className="wt-recent-extra-metrics">
              {extraMetrics.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{statsNumber(value)}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
      <footer className="wt-recent-details-footer">
        <div>
          <span>
            {t("战局 ID")}
            {match.roomId}
          </span>
          {current?.data && (
            <span>
              {t("更新于")}
              <RelativeTime value={current.data.fetchedAt} />
            </span>
          )}
        </div>
        {url && (
          <a href={url} target="_blank" rel="noreferrer">
            {t("查看官方录像 ↗")}
          </a>
        )}
      </footer>
    </Modal>
  );
}
