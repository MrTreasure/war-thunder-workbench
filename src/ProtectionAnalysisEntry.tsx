import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { statsRequest, StatsError } from "./player-stats-api";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import site from "../data/protection-site.json";
import goldenEagles from "../data/site-golden-eagles.json";

type Quote = {
  vehicleId: string;
  cost: number;
  credits: { enabled: boolean; remaining: number | null; total: number | null };
};
type EntryResult = { destination: string } | { insufficient: true };
type PendingEntry = { requestId: string; entryKey: string };

const preview =
  import.meta.env.VITE_WT_PROTECTION_PREVIEW === "1" ||
  import.meta.env.VITE_WT_GOLD_PREVIEW === "1";
const route = preview ? site.previewApiPrefix : site.apiPrefix;
const pendingStorageKey = (identity: string, vehicleId: string) =>
  `wt-protection-pending-v1:${preview ? "preview:" : ""}${identity}:${vehicleId}`;

async function enterAnalysis(
  vehicleId: string,
  identity: string | undefined,
): Promise<EntryResult> {
  if (!identity) throw Error("请登录后进入击毁分析。");
  const storageKey = pendingStorageKey(identity, vehicleId);
  let pending: PendingEntry | null = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (
      saved &&
      /^[a-f0-9]{64}$/.test(saved.entryKey) &&
      /^[A-Za-z0-9_-]{16,100}$/.test(saved.requestId)
    )
      pending = saved;
  } catch {
    /* The in-flight request remains idempotent without session storage. */
  }
  // Recheck a changed price once; the server rejects it before spending anything.
  for (let attempt = 0; attempt < 2; attempt++) {
    const quote = await statsRequest<Quote>(
      `${route}/quote?vehicle=${encodeURIComponent(vehicleId)}`,
    );
    if (
      quote.vehicleId !== vehicleId ||
      ![0, goldenEagles.analysis.additionalEntryCost].includes(quote.cost)
    )
      throw Error("分析费用信息不正确，请重试。");
    const enough =
      quote.cost === 0 ||
      (quote.credits.enabled &&
        (quote.credits.total === null || (quote.credits.remaining ?? 0) >= quote.cost));
    // A saved attempt may already have succeeded before its response was lost.
    if (!enough && !pending) return { insufficient: true };
    pending ??= {
      requestId: crypto.randomUUID(),
      entryKey: [...crypto.getRandomValues(new Uint8Array(32))]
        .map((n) => n.toString(16).padStart(2, "0"))
        .join(""),
    };
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(pending));
    } catch {}
    try {
      const entry = await statsRequest<{ vehicleId: string }>(`${route}/entries`, {
        ...pending,
        vehicleId,
        expectedCost: quote.cost,
      });
      if (entry.vehicleId !== vehicleId) throw Error("分析载具不匹配，请重试。");
      const destination = new URL(preview ? site.previewUrl : site.url);
      destination.searchParams.set("vehicle", vehicleId);
      destination.hash = new URLSearchParams({ entry: pending.entryKey }).toString();
      // Keep the request receipt until navigation, so an unmount cannot lose it.
      return { destination: destination.href };
    } catch (failure) {
      if (
        failure instanceof StatsError &&
        ["ANALYSIS_PRICE_CHANGED", "ANALYSIS_REQUEST_EXPIRED"].includes(failure.code)
      ) {
        pending = null;
        try {
          sessionStorage.removeItem(storageKey);
        } catch {}
        if (attempt === 0) continue;
      }
      if (failure instanceof StatsError && failure.code === "QUOTA_EXCEEDED")
        return { insufficient: true };
      throw failure;
    }
  }
  throw Error("分析权限已更新，请重试。");
}

export function ProtectionAnalysisEntry({
  vehicleId,
  close,
}: {
  vehicleId: string;
  close: () => void;
}) {
  useLocale();
  const account = useWorkbenchAccount();
  const identity = account.user?.id;
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{
    attempt: number;
    message: string;
    insufficient: boolean;
  } | null>(null);
  const operation = useRef<{ key: string; promise: Promise<EntryResult> } | null>(null);
  useEffect(() => {
    let active = true;
    const key = `${identity}:${vehicleId}:${attempt}`;
    // Reuse the operation during React effect replay; never create a second debit.
    if (operation.current?.key !== key)
      operation.current = { key, promise: enterAnalysis(vehicleId, identity) };
    void operation.current.promise
      .then((result) => {
        if (!active) return;
        if ("destination" in result) {
          try {
            if (identity) sessionStorage.removeItem(pendingStorageKey(identity, vehicleId));
          } catch {}
          location.assign(result.destination);
        } else setFailure({ attempt, message: "可用红票不足，本次未扣费。", insufficient: true });
      })
      .catch((error) => {
        if (active)
          setFailure({
            attempt,
            message: error instanceof Error ? error.message : "进入分析失败，请重试。",
            insufficient: false,
          });
      });
    return () => {
      active = false;
    };
  }, [identity, vehicleId, attempt]);
  if (!failure || failure.attempt !== attempt) return null;
  return (
    <Modal
      title={failure.insufficient ? t("红票不足") : t("暂时无法进入分析")}
      close={close}
      className="wt-query-credit-dialog"
    >
      <p role="alert">{failure.message}</p>
      <div className="modal-actions">
        {failure.insufficient && (
          <Link className="wt-red-tickets-cta" to="/red-tickets" preload={false} onClick={close}>
            {t("获取更多红票 →")}
          </Link>
        )}
        <button type="button" onClick={() => setAttempt((value) => value + 1)}>
          {t("重新检查")}
        </button>
        <button type="button" onClick={close}>
          {t("关闭")}
        </button>
      </div>
    </Modal>
  );
}
