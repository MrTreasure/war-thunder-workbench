import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { statsRequest, StatsError } from "./player-stats-api";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import site from "../data/protection-site.json";
import goldenEagles from "../data/site-golden-eagles.json";

type Quote = { vehicleId: string; cost: number; dailyFreeVehicles: number; freeVehiclesUsed: number;
  credits: { enabled: boolean; remaining: number | null; total: number | null } };
export function ProtectionAnalysisEntry({ vehicleId, close }: { vehicleId: string; close: () => void }) {
  const account = useWorkbenchAccount();
  const [result, setResult] = useState<{ key: string; quote: Quote | null; error: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<{ requestId: string; entryKey: string } | null>(null);
  const identity = account.session?.user?.id;
  const route = import.meta.env.VITE_WT_GOLD_PREVIEW === "1" ? site.previewApiPrefix : site.apiPrefix;
  const requestKey = `${vehicleId}:${identity}:${route}:${attempt}`;
  const loading = result?.key !== requestKey;
  const quote = loading ? null : result?.quote;
  const requestError = loading ? "" : result?.error;
  useEffect(() => {
    const controller = new AbortController();
    void statsRequest<Quote>(`${route}/quote?vehicle=${encodeURIComponent(vehicleId)}`, undefined, controller.signal)
      .then(value => {
        if (value.vehicleId !== vehicleId || ![0, goldenEagles.analysis.additionalEntryCost].includes(value.cost))
          throw Error("分析费用信息不正确，请重新加载。");
        if (!controller.signal.aborted) setResult({ key: requestKey, quote: value, error: "" });
      }).catch(failure => { if (!controller.signal.aborted) setResult({ key: requestKey, quote: null, error: failure instanceof Error ? failure.message : "无法读取分析权限" }); });
    return () => controller.abort();
  }, [vehicleId, route, requestKey]);
  async function enter() {
    if (busy || !quote || !identity) return;
    setBusy(true); setError("");
    const pendingKey = `wt-protection-pending-v1:${identity}:${vehicleId}`;
    if (!pending.current) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
        if (saved && /^[a-f0-9]{64}$/.test(saved.entryKey) && /^[A-Za-z0-9_-]{16,100}$/.test(saved.requestId)) pending.current = saved;
      } catch { /* A new attempt can proceed when session storage is unavailable. */ }
    }
    pending.current ??= { requestId: crypto.randomUUID(), entryKey: [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, "0")).join("") };
    try { sessionStorage.setItem(pendingKey, JSON.stringify(pending.current)); } catch {}
    try {
      const entry = await statsRequest<{ vehicleId: string; entryId: string }>(`${route}/entries`, {
        ...pending.current, vehicleId, expectedCost: quote.cost,
      });
      if (entry.vehicleId !== vehicleId) throw Error("分析载具不匹配，请重新进入。");
      const destination = new URL(site.url);
      destination.searchParams.set("vehicle", vehicleId);
      destination.hash = new URLSearchParams({ entry: pending.current.entryKey }).toString();
      try { sessionStorage.removeItem(pendingKey); } catch {}
      // The fragment carries only a short-lived analysis capability, never the account token.
      location.assign(destination);
    } catch (failure) {
      if (failure instanceof StatsError && ["ANALYSIS_PRICE_CHANGED", "ANALYSIS_REQUEST_EXPIRED"].includes(failure.code)) {
        pending.current = null; setAttempt(v => v + 1);
        try { sessionStorage.removeItem(pendingKey); } catch {}
      }
      setError(failure instanceof Error ? failure.message : "进入分析失败，请重试");
      setBusy(false);
      void account.refreshSession().catch(() => {});
    }
  }
  const enough = quote?.cost === 0 || (quote?.credits.enabled && (quote.credits.total === null || (quote.credits.remaining ?? 0) >= quote.cost));
  return <Modal title="进入击毁分析" close={busy ? () => {} : close}>
    <p>每天前 {goldenEagles.analysis.dailyFreeVehicles} 个不同载具免费，其他载具每次主动进入消耗 {goldenEagles.analysis.additionalEntryCost} 金鹰。</p>
    {loading && <output>正在读取分析权限…</output>}
    {quote && <>
      <p>今日免费载具已用 {quote.freeVehiclesUsed} / {quote.dailyFreeVehicles}。</p>
      <p>本次{quote.cost === 0 ? "免费" : `消耗 ${quote.cost} 金鹰`} · 可用金鹰 {quote.credits.total === null && quote.credits.enabled ? "不限" : quote.credits.remaining ?? 0}</p>
      <p>本次分析权限当日有效。刷新页面或重试同一请求不重复扣减。</p>
    </>}
    <p className="calc-note">{goldenEagles.notice}</p>
    {(error || requestError) && <p role="alert">{error || requestError}</p>}
    <div className="modal-actions">
      {!quote && !loading && <button type="button" onClick={() => setAttempt(v => v + 1)}>重新加载</button>}
      <button type="button" disabled={loading || busy || !quote || !enough} onClick={() => void enter()}>
        {busy ? "正在进入…" : quote?.cost ? `消耗 ${quote.cost} 金鹰并进入` : "免费进入"}
      </button>
    </div>
  </Modal>;
}
