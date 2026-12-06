import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { StatsError } from "./player-stats-api";
import { readRecentMatchRelations, type RecentMatchRelations } from "./player-recent-matches-api";

export const replayRelationsEnabled =
  import.meta.env.DEV || import.meta.env.VITE_WT_CATALOG_SOURCE === "preview";
const label = (person: { nickname: string | null; key: string }) =>
  person.nickname ?? `玩家 · ${person.key.slice(0, 8).toUpperCase()}`;
const errorLabel = (error: unknown) =>
  error instanceof StatsError && error.code === "REPLAY_ROSTER_UNAVAILABLE"
    ? "暂无可用名单。"
    : "名单加载失败。";
const elapsed = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function ReplayRoster({ snapshot, room }: { snapshot: string; room: string }) {
  useLocale();
  const [data, setData] = useState<RecentMatchRelations | null>(null);
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readRecentMatchRelations(snapshot, room, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setData(result);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(errorLabel(reason));
      },
    );
    return () => controller.abort();
  }, [snapshot, room, requested]);
  return (
    <section
      className="wt-replay-relations wt-replay-match-roster"
      aria-label={t("队友和对手名单")}
      aria-busy={!data && !error}
    >
      <div className="wt-replay-relation-header">
        <h3>{t("队友与对手")}</h3>
        {error && (
          <button
            type="button"
            className="quiet-button"
            onClick={() => {
              setError("");
              setRequested((value) => value + 1);
            }}
          >
            {t("重试")}
          </button>
        )}
      </div>
      {!data && (
        <output className="wt-recent-note wt-replay-status">{error || t("加载名单…")}</output>
      )}
      {data && (
        <>
          <div className="wt-replay-roster-grid">
            {(
              [
                ["teammate", t("队友")],
                ["opponent", t("对手")],
              ] as const
            ).map(([relation, title]) => {
              const people = data.participants.filter((person) => person.relation === relation);
              return (
                <section key={relation}>
                  <h4>
                    {title} <span>{people.length}</span>
                  </h4>
                  {people.length ? (
                    <ul>
                      {people.map((person) => (
                        <li key={person.key}>
                          <span>{label(person)}</span>
                          {person.nickname && (
                            <Link
                              className="wt-recent-text-button"
                              to="/stats"
                              search={{ player: person.nickname, view: "recent" }}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`查看 ${person.nickname} 的最近战绩（新标签页）`}
                              preload={false}
                            >
                              {t("查看战绩")}
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="wt-recent-note">{t("无")}</p>
                  )}
                </section>
              );
            })}
          </div>
          {!!data.killEvents?.length && (
            <section>
              <h4>{t("个人击杀记录")}</h4>
              <ol className="wt-replay-kills">
                {[...data.killEvents]
                  .sort((left, right) => left.elapsedSeconds - right.elapsedSeconds)
                  .map((event, index) => {
                    const person = data.participants.find(
                      (entry) => entry.key === event.participantKey,
                    );
                    return (
                      person && (
                        <li key={`${event.participantKey}:${event.elapsedSeconds}:${index}`}>
                          <time>{elapsed(event.elapsedSeconds)}</time>{" "}
                          {event.direction === "outgoing" ? t("击杀：") : t("被击杀，击杀者：")}{" "}
                          {label(person)}
                        </li>
                      )
                    );
                  })}
              </ol>
            </section>
          )}
        </>
      )}
    </section>
  );
}
