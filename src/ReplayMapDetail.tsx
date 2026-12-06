import { Link, useLocation, useNavigate, useParams, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { mountReplaySandbox } from "../docs/replay-sandbox-preview/sandbox.mjs";
import type { BrowserReplayProgress } from "../docs/replay-sandbox-preview/browser-replay-client.mjs";
import { GameButton } from "./components/GameButton";
import { LoadingStatus } from "./components/LoadingStatus";
import { isReplayRoomId, type ReplayStatsReturn } from "./components/ReplayMapLink";
import { StatsError } from "./player-stats-api";
import { openReplayMap } from "./replay-map-api";
import { createReplayMapShell } from "./replay-map-shell";
import { replayLocale, replayText } from "./replay-ui-language";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import "./replay-map-detail.css";

type ReplayResult = Awaited<ReturnType<typeof openReplayMap>>;
type RequestResult = { key: string; replay: ReplayResult } | { key: string; error: string };

function progressLabel(progress?: BrowserReplayProgress) {
  if (progress?.phase === "downloading") return replayText("正在下载官方录像 {0}/{1}…", progress.complete, progress.count);
  if (progress?.phase === "decoding") return replayText("正在浏览器内解析录像…");
  if (progress?.phase === "reviewing") return replayText("正在审核本局昵称…");
  return replayText("正在获取官方录像…");
}

function replayOpenError(error: unknown) {
  if (error instanceof StatsError && error.code === "REPLAY_MAP_NOT_FOUND")
    return replayText("这场对局还没有可用的地图回放，可先查看官方录像。");
  if (error instanceof StatsError && error.code === "REPLAY_MAP_UNAVAILABLE")
    return replayText("地图回放暂不可用，可先查看官方录像。");
  if (error instanceof TypeError || (error instanceof StatsError && error.code === "REQUEST_FAILED"))
    return replayText("无法连接地图回放服务，可先查看官方录像。");
  return replayText(error instanceof Error ? error.message : "地图回放暂时无法打开。");
}

function ReplaySurface({ replay, backLabel, onBack, onError, onSettled }: {
  replay: ReplayResult;
  backLabel: string;
  onBack: () => void;
  onError: (error: string) => void;
  onSettled: () => void;
}) {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const [accepted, setAccepted] = useState(!replay.settle);
  useEffect(() => {
    if (!host.current) return;
    const controller = new AbortController();
    let root: ShadowRoot | undefined;
    let cleanup: (() => void) | undefined;
    try {
      root = createReplayMapShell(host.current);
      const back = root.getElementById("exit-replay");
      if (back) back.textContent = backLabel;
      cleanup = mountReplaySandbox(root, replay.assets, replay.matches, {
        browserDetails: replay.browserDetails,
        onExit: onBack,
        recentStatsHref: (nickname) => router.history.createHref(router.buildLocation({
          to: "/stats", search: { player: nickname, view: "recent" },
        }).publicHref),
      });
      if (replay.settle) void replay.settle(controller.signal).then(() => {
        if (controller.signal.aborted) return;
        setAccepted(true);
        onSettled();
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) onError(replayOpenError(error));
      });
    } catch {
      onError(replayText("浏览器无法初始化回放地图。"));
    }
    return () => { controller.abort(); cleanup?.(); root?.replaceChildren(); };
  }, [backLabel, onBack, onError, onSettled, replay, router]);
  return <>
    {!accepted && <div className="wt-replay-map-access">
      <GameButton onClick={onBack}>{backLabel}</GameButton>
      <LoadingStatus label={replayText("正在确认地图回放…")} />
    </div>}
    <div ref={host} className="wt-replay-map-surface" inert={!accepted} style={accepted ? undefined : { visibility: "hidden" }} aria-label={`${replay.mapName} · ${replayText("地图回放")}`} />
  </>;
}

export function ReplayMapDetail() {
  const { roomId } = useParams({ from: "/_workbench/replays_/$roomId" });
  const navigate = useNavigate();
  const statsReturn = useLocation({ select: ({ state }) =>
    (state as { replayStatsReturn?: ReplayStatsReturn }).replayStatsReturn,
  });
  const snapshot = statsReturn?.snapshot;
  const backLabel = replayText(statsReturn ? "‹ 返回战绩" : "‹ 最近对局");
  const onBack = useCallback(() => {
    if (statsReturn) void navigate({ to: "/stats", search: statsReturn, replace: true });
    else void navigate({ to: "/replays", replace: true });
  }, [statsReturn, navigate]);
  const account = useWorkbenchAccount();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<RequestResult | null>(null);
  const [progress, setProgress] = useState<{ key: string; stage: BrowserReplayProgress }>();
  const valid = isReplayRoomId(roomId);
  const accountId = account.user?.id;
  const requestKey = valid && !account.initializing && accountId
    ? `${accountId}:${account.identityVersion}:${roomId}:${snapshot ?? ""}:${attempt}`
    : null;
  const current = result?.key === requestKey ? result : null;
  const onSurfaceError = useCallback((error: string) => {
    if (requestKey) setResult({ key: requestKey, error });
  }, [requestKey]);
  const refreshSession = account.refreshSession;
  const onSettled = useCallback(() => { void refreshSession().catch(() => {}); }, [refreshSession]);
  useEffect(() => {
    if (!requestKey || !accountId) return;
    const controller = new AbortController();
    void openReplayMap(roomId, { accountId, snapshot, signal: controller.signal,
      onProgress: (stage) => { if (!controller.signal.aborted) setProgress({ key: requestKey, stage }); },
    }).then((replay) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, replay });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, error: replayOpenError(error) });
    });
    return () => controller.abort();
  }, [accountId, requestKey, roomId, snapshot]);

  return (
    <section className="wt-replay-map-detail" aria-label={replayText("地图回放")}>
      {(!current || "error" in current) && <header className="wt-replay-map-heading">
        {statsReturn ? <Link to="/stats" search={statsReturn} replace preload={false}>{backLabel}</Link>
          : <Link to="/replays" replace preload={false}>{backLabel}</Link>}
        <h1>{replayText("地图回放")}</h1>
        {valid && <a
          href={`https://warthunder.com/${replayLocale()}/tournament/replay/${roomId}`}
          target="_blank"
          rel="noreferrer"
        >{replayText("官方录像")} #{roomId} ↗</a>}
      </header>}
      {!valid ? <p role="alert">{replayText("官方录像 ID 无效。")}</p>
        : account.initializing ? <LoadingStatus label={replayText("正在检查登录状态…")} />
          : !requestKey ? <div className="wt-replay-map-access">
            <p>{replayText("登录账号后查看有权限的对局。")}</p>
            <GameButton disabled={account.busy} onClick={() => void account.login()}>{replayText("登录账号")}</GameButton>
          </div>
            : !current ? <LoadingStatus label={progressLabel(progress?.key === requestKey ? progress.stage : undefined)} />
              : "error" in current ? <div className="wt-replay-map-access" role="alert">
                <p>{current.error}</p>
                <GameButton onClick={() => setAttempt((value) => value + 1)}>{replayText("重试")}</GameButton>
              </div>
                : <ReplaySurface key={requestKey} replay={current.replay} backLabel={backLabel} onBack={onBack}
                  onError={onSurfaceError} onSettled={onSettled} />}
    </section>
  );
}
