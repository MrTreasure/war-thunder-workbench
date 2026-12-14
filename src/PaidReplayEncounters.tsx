import { useEffect, useRef, useState } from "react";
import { StatsError, statsRequest } from "./player-stats-api";

type EncounterOptions = {
  maxDays: number | null;
  matchLimits: number[];
  preview: true;
};
type EncounterRow = { key: string; matches: number; lastAt: string | null };
type EncounterResult = {
  eligible: number;
  verified: number;
  unknownTimes: number;
  truncated: boolean;
  teammates: EncounterRow[];
  opponents: EncounterRow[];
};
type EncounterReceipt =
  | { status: "pending"; requestId: string; matchLimit: number | null }
  | {
      status: "failed";
      requestId: string;
      matchLimit: number | null;
      errorCode: string;
    }
  | {
      status: "ready";
      requestId: string;
      matchLimit: number | null;
      result: EncounterResult;
    };
type Submission = { requestId: string; matchLimit: number | null; readOnly?: true };

function readPreviousQuery(key: string): Submission | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      !value ||
      typeof value !== "object" ||
      !("requestId" in value) ||
      typeof value.requestId !== "string" ||
      !/^enc_[a-f0-9]{32}$/.test(value.requestId)
    )
      return null;
    const matchLimit = "matchLimit" in value ? value.matchLimit : null;
    return {
      requestId: value.requestId,
      matchLimit:
        typeof matchLimit === "number" && Number.isSafeInteger(matchLimit) && matchLimit > 0
          ? matchLimit
          : null,
      readOnly: true,
    };
  } catch {
    return null;
  }
}

function keepPreviousQuery(key: string, submission: Submission | null) {
  try {
    if (submission) sessionStorage.setItem(key, JSON.stringify(submission));
    else sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

const matchLabel = (limit: number) => `最近 ${limit} 条`;
const failureMessage = (code: string) => {
  if (code === "QUOTA_EXCEEDED") return "当前无法发起相遇查询。";
  if (code === "REPLAY_TOO_FEW_MATCHES") return "可核验对局不足 2 场。";
  if (code === "REPLAY_ROSTER_UNAVAILABLE") return "未能核验对局名单。";
  if (code === "REPLAY_LIMITED") return "官方回放暂时限流。";
  return "查询未完成，可稍后重新查询。";
};

export function PaidReplayEncounters({
  snapshot,
  timeLabel,
}: {
  snapshot: string;
  timeLabel: (value: string | null) => string;
}) {
  const path = `replay-encounter-preview/players/${encodeURIComponent(snapshot)}/recent-matches/encounters`;
  const storageKey = `wt-replay-encounter-v1:${snapshot}`;
  const [options, setOptions] = useState<EncounterOptions | null>(null);
  const [selectedLimit, setSelectedLimit] = useState<number | null>(null);
  const [active, setActive] = useState<Submission | null>(() => readPreviousQuery(storageKey));
  const [paused, setPaused] = useState<Submission | null>(null);
  const [receipt, setReceipt] = useState<EncounterReceipt | null>(null);
  const [error, setError] = useState("");
  const [policyError, setPolicyError] = useState("");
  const busyRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void statsRequest<EncounterOptions>(path, undefined, controller.signal).then(
      (reply) => {
        if (controller.signal.aborted) return;
        if (
          !Array.isArray(reply.matchLimits) ||
          reply.matchLimits.length === 0 ||
          reply.matchLimits.some((limit) => !Number.isSafeInteger(limit) || limit <= 0)
        ) {
          setPolicyError("相遇查询正在更新，请稍后重试。");
          return;
        }
        setOptions(reply);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) {
          setPolicyError(
            reason instanceof StatsError &&
              ["LOGIN_REQUIRED", "INVALID_TICKET"].includes(reason.code)
              ? "登录后可查询重复遇到的队友和对手。"
              : "相遇查询暂不可用，请稍后重试。",
          );
        }
      },
    );
    return () => controller.abort();
  }, [path]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const submitted = active;
    let attempts = 0;
    function accept(reply: EncounterReceipt) {
      if (controller.signal.aborted) return;
      if (
        reply.requestId !== submitted.requestId ||
        (submitted.matchLimit !== null && reply.matchLimit !== submitted.matchLimit)
      ) {
        pause(new Error("查询凭据不一致，请恢复查询。"));
        return;
      }
      if (reply.status === "pending") {
        timer = setTimeout(
          () => {
            void statsRequest<EncounterReceipt>(
              `${path}?requestId=${submitted.requestId}`,
              undefined,
              controller.signal,
            ).then(accept, pause);
          },
          attempts++ < 5 ? 3500 : 8000,
        );
        return;
      }
      busyRef.current = false;
      setActive(null);
      setPaused(null);
      setReceipt(reply);
    }
    function pause(reason: unknown) {
      if (controller.signal.aborted) return;
      const rejected =
        reason instanceof StatsError &&
        [
          "REPLAY_QUERY_BUSY",
          "QUOTA_EXCEEDED",
          "LOGIN_REQUIRED",
          "LOGIN_EXPIRED",
          "INVALID_INPUT",
          "REQUEST_CONFLICT",
          "REPLAY_QUERY_NOT_FOUND",
        ].includes(reason.code);
      if (!(submitted.readOnly && rejected))
        setError(reason instanceof Error ? reason.message : "查询连接中断。");
      busyRef.current = false;
      setActive(null);
      if (!rejected) setPaused(submitted);
      else {
        keepPreviousQuery(storageKey, null);
        setPaused(null);
      }
    }
    const initial = submitted.readOnly
      ? statsRequest<EncounterReceipt>(
          `${path}?requestId=${submitted.requestId}`,
          undefined,
          controller.signal,
        )
      : statsRequest<EncounterReceipt>(
          path,
          { requestId: submitted.requestId, matchLimit: submitted.matchLimit },
          controller.signal,
        );
    void initial.then(accept, pause);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, path, storageKey]);

  const completed = receipt?.status === "ready" ? receipt : null;
  const result = completed?.result;
  const limits = options?.matchLimits ?? [];
  const matchLimit = selectedLimit ?? (limits.includes(20) ? 20 : limits[0]) ?? 0;
  const pendingLimit = active?.matchLimit ?? paused?.matchLimit ?? matchLimit;
  function submit() {
    if (busyRef.current || !options) return;
    busyRef.current = true;
    setError("");
    const submission = paused ?? {
      matchLimit,
      requestId: `enc_${crypto.randomUUID().replaceAll("-", "")}`,
    };
    keepPreviousQuery(storageKey, submission);
    setReceipt(null);
    setActive(submission);
  }

  return (
    <section className="wt-replay-relations" aria-label="最近遇到的玩家">
      <div className="wt-replay-relation-header">
        <h3>最近遇到的玩家</h3>
        {options && (
          <div className="wt-replay-query-controls">
            <label>
              对局条数{" "}
              <select
                value={limits.includes(pendingLimit) ? pendingLimit : matchLimit}
                onChange={(event) => setSelectedLimit(Number(event.target.value))}
                disabled={!!active || !!paused}
              >
                {limits.map((value) => (
                  <option key={value} value={value}>
                    {matchLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="quiet-button" disabled={!!active} onClick={submit}>
              {active ? "查询中…" : paused ? "恢复同一次查询" : "查询"}
            </button>
          </div>
        )}
      </div>
      {options?.maxDays != null && (
        <p className="wt-recent-note">限近 {options.maxDays} 天</p>
      )}
      {policyError && <p className="wt-recent-note">{policyError}</p>}
      {active && <output className="wt-recent-note wt-replay-status">正在查询…</output>}
      {error && <output className="wt-recent-note wt-replay-status">{error}</output>}
      {receipt?.status === "failed" && (
        <output className="wt-recent-note wt-replay-status">
          {failureMessage(receipt.errorCode)}
        </output>
      )}
      {completed && result && (
        <>
          <p className="wt-recent-note">
            {completed.matchLimit ? matchLabel(completed.matchLimit) : "历史查询"} · 名单已核验{" "}
            {result.verified}/{result.eligible} 场
            {result.truncated ? " · 只展示已读取部分" : ""}
            {result.unknownTimes ? ` · ${result.unknownTimes} 场时间未知` : ""}
          </p>
          <div className="wt-replay-roster-grid">
            {(
              [
                ["重复队友 TOP 10", result.teammates, "没有两场及以上同队的玩家。"],
                ["重复对手 TOP 10", result.opponents, "没有两场及以上交手的玩家。"],
              ] as const
            ).map(([title, rows, emptyMessage]) => (
              <section key={title}>
                <h4>{title}</h4>
                {rows.length ? (
                  <ol className="wt-replay-rank-list">
                    {rows.map((person) => (
                      <li key={person.key}>
                        <strong>玩家 · {person.key.slice(0, 8).toUpperCase()}</strong>
                        <span>
                          {person.matches} 场 · 上次 {timeLabel(person.lastAt)}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="wt-recent-note">{emptyMessage}</p>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
