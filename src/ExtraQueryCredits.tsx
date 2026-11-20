import { useRef, useState } from "react";
import { QueryPointsBalance } from "./QueryPointsBalance";
import { GoldAcquisitionDialog } from "./GoldAcquisitionDialog";
import { Modal } from "./Modal";
import type { StatsConfig, StatsSession } from "./player-stats-api";
import goldenEagles from "../data/site-golden-eagles.json";

/** The existing private ledger supplies balances; currency naming is presentation. */
export function ExtraQueryCredits({ session, refresh }: {
  session: StatsSession;
  refresh: () => Promise<unknown>;
  config: StatsConfig | null;
}) {
  const [open, setOpen] = useState(false);
  const [acquisitionOpen, setAcquisitionOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const credits = session.credits;
  const balance = !credits ? "—" : !credits.enabled ? "0" : credits.total === null
    ? "不限" : (credits.remaining?.toLocaleString("zh-CN") ?? "—");
  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function explain() {
    setOpen(true); setRefreshing(true); setError(false);
    void refresh().catch(() => setError(true)).finally(() => setRefreshing(false));
  }
  return <div className="wt-extra-query-credits">
    <button ref={trigger} className="wt-extra-query-credit-button" type="button" onClick={explain}
      aria-haspopup="dialog" aria-expanded={open}><QueryPointsBalance value={balance} /></button>
    {acquisitionOpen && <GoldAcquisitionDialog close={() => setAcquisitionOpen(false)} />}
    {open && <Modal title="站内金鹰" close={close} className="wt-query-credit-dialog">
      <p>{goldenEagles.notice}</p>
      <p className="wt-query-credit-balance"><QueryPointsBalance value={balance} /></p>
      {refreshing && <output>正在更新余额…</output>}
      {error && <p role="alert">余额更新失败，请稍后重试。</p>}
      <dl className="wt-query-credit-rates" aria-label="金鹰消耗规则">
        <div><dt>新查询</dt><dd>{credits?.costs?.query ?? "—"} 金鹰／次</dd></div>
        <div><dt>新战报</dt><dd>{credits?.costs?.report ?? "—"} 金鹰／次</dd></div>
        <div><dt>账号估值</dt><dd>{credits?.costs?.valuation ?? "—"} 金鹰／次</dd></div>
        <div><dt>额外载具当日解锁</dt><dd>{goldenEagles.analysis.additionalEntryCost} 查询点／辆</dd></div>
      </dl>
      {session.gold?.preview && <p>预览金鹰独立记录，不影响正式账号余额。</p>}
      <button type="button" onClick={() => { setOpen(false); setAcquisitionOpen(true); }}>获取更多查询金鹰</button>
      <p>缓存命中不扣金鹰；请求失败释放预占，同一请求重试不重复扣减。</p>
      {!!credits?.reserved && <p>处理中预占 {credits.reserved.toLocaleString("zh-CN")} 金鹰，已从可用余额中扣除。</p>}
    </Modal>}
  </div>;
}
