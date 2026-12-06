import { useCallback, useEffect, useState } from "react";
import { clearReplayPreviewCache, inspectReplayPreviewCache } from "../replay-preview-cache.mjs";
import {
  clearReplayResultCache,
  inspectReplayResultCache,
  purgeLegacyReplayParts,
  replayCacheScope,
} from "../replay-result-cache.mjs";

type Usage = Awaited<ReturnType<typeof inspectReplayPreviewCache>>;

function CacheSection({ title, description, label, inspect, clear }: {
  title: string;
  description: string;
  label: string;
  inspect: () => Promise<Usage>;
  clear: () => Promise<void>;
}) {
  const [usage, setUsage] = useState<Usage | undefined>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void inspect().then((result) => {
      if (active) setUsage(result);
    }, () => {
      if (active) setError("暂时无法读取本机缓存。");
    });
    return () => { active = false; };
  }, [inspect]);

  return (
    <section>
      <h3>{title}</h3>
      <p>{description}</p>
      {!error && <output>{usage === undefined ? "正在读取…" : usage === null
        ? "此浏览器不支持本机文件缓存。"
        : `${usage.count} 个${label} · ${(usage.bytes / 1048576).toFixed(2)} MiB`}</output>}
      {confirm ? <div className="wt-account-actions">
        <button type="button" disabled={busy} onClick={() => {
          setBusy(true);
          setError("");
          void clear().then(inspect).then(setUsage)
            .catch(() => setError("清理未完成，请重试。"))
            .finally(() => { setConfirm(false); setBusy(false); });
        }}>{busy ? "正在清理…" : `确认清理${label}`}</button>
        <button type="button" disabled={busy} onClick={() => setConfirm(false)}>取消</button>
      </div> : <button type="button" disabled={!usage?.count} onClick={() => setConfirm(true)}>清理{label}</button>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function ReplayLocalStorage({ accountId }: { accountId: string }) {
  const inspect = useCallback(async () => {
    const scope = await replayCacheScope(accountId);
    await purgeLegacyReplayParts(scope);
    return inspectReplayResultCache(scope);
  }, [accountId]);
  const clear = useCallback(async () => {
    const scope = await replayCacheScope(accountId);
    await purgeLegacyReplayParts(scope);
    await clearReplayResultCache(scope);
  }, [accountId]);

  return <div className="wt-account-form">
    {accountId && <CacheSection key={accountId}
      title="本账号浏览器复盘缓存" label="复盘结果"
      description="仅在此浏览器保存本账号最近一局的已审核结果，不保存原始录像，不上传云端。"
      inspect={inspect} clear={clear}
    />}
    <CacheSection
      title="加密预览包缓存" label="加密预览包"
      description="此浏览器的加密预览包独立保存，不上传云端；清理不会影响复盘结果、地图草稿、车库或出击队列。"
      inspect={inspectReplayPreviewCache} clear={clearReplayPreviewCache}
    />
  </div>;
}
