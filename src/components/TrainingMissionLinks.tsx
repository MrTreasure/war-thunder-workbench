import { useEffect, useId, useRef, useState } from "react";
import { useWorkbenchAccount } from "../WorkbenchAccount";
import { statsRequest } from "../player-stats-api";
import {
  trainingResourceId,
  validateTrainingLinks,
  type TrainingLink,
} from "../training-mission-links";
import { GameButton, GameLinkButton } from "./GameButton";

type Props = { missionURL: string; zipURL?: string; label: string };

export function TrainingTaskLink(props: Omit<Props, "zipURL">) {
  return <TrainingMissionLinks {...props} />;
}

export function TrainingMissionLinks({ missionURL, zipURL, label }: Props) {
  const { user, initializing, busy, login, error, identityVersion } = useWorkbenchAccount();
  if (initializing) return <output className="wt-cas-hint">正在确认登录状态…</output>;
  if (!user)
    return (
      <div className="wt-cas-actions">
        <GameButton tone="primary" busy={busy} onClick={() => void login().catch(() => {})}>
          登录后获取任务链接
        </GameButton>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  let resourceIds: string[];
  try {
    resourceIds = [trainingResourceId(missionURL, "blk")];
    if (zipURL) resourceIds.push(trainingResourceId(zipURL, "zip"));
  } catch {
    return (
      <p className="wt-cas-hint" role="alert">
        训练任务资源无效。
      </p>
    );
  }
  // A new identity or resource set unmounts the previous request and its copy state
  // synchronously. Old account links never survive until an effect cleanup runs.
  const scope = JSON.stringify([user.id, identityVersion, ...resourceIds]);
  return <IssuedLinks key={scope} ownerId={user.id} resourceIds={resourceIds} label={label} />;
}

function IssuedLinks({
  ownerId,
  resourceIds,
  label,
}: {
  ownerId: string;
  resourceIds: string[];
  label: string;
}) {
  const [missionId, zipId = ""] = resourceIds;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    ownerId: string;
    missionId: string;
    zipId: string;
    items: TrainingLink[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestedIds = zipId ? [missionId, zipId] : [missionId];
    void statsRequest<unknown>(
      "account/training-links",
      { resourceIds: requestedIds },
      controller.signal,
    )
      .then((payload) => {
        if (controller.signal.aborted) return;
        const items = validateTrainingLinks(payload, ownerId, requestedIds);
        setResult({ ownerId, missionId, zipId, items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [ownerId, missionId, zipId, attempt]);

  const current =
    result?.ownerId === ownerId && result.missionId === missionId && result.zipId === zipId
      ? result
      : null;
  if (!current)
    return failed ? (
      <div className="wt-cas-actions">
        <p role="alert">任务链接签发失败，请重试。</p>
        <GameButton
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          重试获取链接
        </GameButton>
      </div>
    ) : (
      <output className="wt-cas-hint">正在获取任务链接…</output>
    );
  const [mission, archive] = current.items;
  async function copyURL() {
    const controller = controllerRef.current;
    if (!controller || controller.signal.aborted) return;
    try {
      await navigator.clipboard.writeText(mission.url);
      if (!controller.signal.aborted) setCopied({ url: mission.url, ok: true });
    } catch {
      if (controller.signal.aborted) return;
      setCopied({ url: mission.url, ok: false });
      if (input.current?.value === mission.url) {
        input.current.focus();
        input.current.select();
      }
    }
  }
  return (
    <>
      <label className="wt-cas-url-label" htmlFor={inputId}>
        {label}任务完整URL
      </label>
      <input
        id={inputId}
        ref={input}
        className="wt-cas-url"
        type="text"
        value={mission.url}
        readOnly
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="wt-cas-actions">
        <GameButton tone="primary" onClick={() => void copyURL()}>
          复制任务URL
        </GameButton>
        {archive && (
          <GameLinkButton href={archive.url} download>
            下载任务 ZIP
          </GameLinkButton>
        )}
        <output className="wt-cas-copy-result" aria-live="polite">
          {copied?.url === mission.url
            ? copied.ok
              ? "已复制，可到游戏内粘贴。"
              : "自动复制未成功，请选中上方完整URL手动复制。"
            : ""}
        </output>
      </div>
      <p className="wt-cas-hint">链接包含当前账号ID，请勿当作匿名链接。</p>
    </>
  );
}
