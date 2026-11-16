import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace, type Workspace } from "./workspace-context";

export function TreeGarageSync() {
  useLocale();
  const { session } = useWorkbenchAccount();
  const workspace = useAccountWorkspace();
  const current = session?.user?.id === workspace?.userId ? workspace : null;
  return <GarageSync key={`${current?.userId}:${current?.binding?.uid}`} workspace={current} />;
}

function GarageSync({ workspace }: { workspace: Workspace | null }) {
  useLocale();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  const flight = useRef(false);
  const reasonId = useId();
  const reason = !workspace
    ? t("请先登录并绑定游戏账号")
    : !workspace.ready
      ? workspace.error || t("正在读取账号绑定信息")
      : !workspace.binding
        ? t("请先绑定本人游戏账号")
        : "";
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);
  async function sync() {
    if (flight.current || reason || !workspace?.binding) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    try {
      await workspace.refreshOwnedGarage();
      if (!mounted.current) return;
      await workspace.reload();
      if (mounted.current) setMessage(t("本人车库已同步，已拥有标记已更新。"));
    } catch (error) {
      if (mounted.current)
        setMessage(error instanceof Error ? error.message : t("车库同步失败，请重试。"));
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div className="wt-tree-garage-sync">
      <button
        className="quiet-button"
        disabled={!!reason || busy}
        aria-busy={busy || undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={t("同步本人车库，更新科技树中的已拥有标记")}
        onClick={() => void sync()}
      >
        {busy ? t("正在同步…") : t("同步载具")}
      </button>
      {reason && <small id={reasonId}>{reason}</small>}
      {message &&
        createPortal(
          <output className="wt-tree-garage-message" aria-live="polite">
            {message}
          </output>,
          document.body,
        )}
    </div>
  );
}
