import { useEffect, useState } from "react";
import "./query-points.css";
import { Modal } from "./Modal";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsRequest } from "./player-stats-api";
import goldenEagles from "../data/site-golden-eagles.json";
import poster from "./assets/qmuse-invite-fb8a5a8fc83ca7ee.png";

type Claim = { id: string; kind: string; external_id: string; amount: number; status: "pending" | "approved" | "rejected"; review_note: string; created_at: string };
const rules = goldenEagles.qmuseRewards.rules;
const endpoint = import.meta.env.VITE_WT_GOLD_PREVIEW === "1" ? "gold-preview/gold-rewards" : "gold-rewards";
const labels = { pending: "待审核", approved: "已发放", rejected: "未通过" };
export function GoldAcquisitionDialog({ close }: { close: () => void }) {
  const account = useWorkbenchAccount();
  const identity = account.session?.user?.id;
  const [kind, setKind] = useState(rules[0].id);
  const [identifiers, setIdentifiers] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [records, setRecords] = useState<{ identity: string; rows: Claim[] } | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  const rule = rules.find(item => item.id === kind)!;
  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    void statsRequest<{ claims: Claim[] }>(endpoint, undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setRecords({ identity, rows: data.claims });
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "提报记录读取失败"); });
    return () => controller.abort();
  }, [identity, revision]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !identity) return;
    const values = [...new Set(identifiers.trim().split(/\s+/).filter(Boolean))];
    const pattern = kind === "invite-registration" ? /^U[0-9]{6,24}$/ : /^[0-9]{6,32}$/;
    if (!values.length || values.length > 20 || values.some(value => !pattern.test(value))) {
      setError(`请填写1至20个${rule.identifier}，以空格分隔。${kind === "invite-registration" ? "UID 以 U 开头。" : "仅填写网址 /app/ 后的数字，不要填写整个链接。"}`); return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      await statsRequest(endpoint, { kind, identifiers: values.join(" ") });
      setMessage(`已提报 ${values.length} 项，人工审核通过后发放。`); setIdentifiers(""); setRevision(value => value + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "提报失败，请重试"); }
    finally { setBusy(false); }
  }
  return <Modal title="获取更多查询金鹰" close={close} className="wt-query-credit-dialog wt-gold-acquisition">
    <p className="calc-note">{goldenEagles.notice}</p>
    <div className="wt-gold-reward-rules">
      {rules.map(item => <section key={item.id}><div><h3>{item.title}</h3><p>{item.condition}</p></div><strong>+{item.amount}<small>查询点</small></strong></section>)}
    </div>
    <div className="wt-gold-invite">
      <a className="wt-gold-invite-link" href={goldenEagles.qmuseRewards.inviteUrl} target="_blank" rel="noopener noreferrer">通过邀请链接注册 QMuse ↗</a>
      <button type="button" onClick={() => setPosterOpen(value => !value)} aria-expanded={posterOpen}>{posterOpen ? "收起邀请海报" : "查看邀请海报"}</button>
    </div>
    {posterOpen && <figure className="wt-gold-poster"><a href={poster} target="_blank" rel="noopener noreferrer"><img src={poster} alt="QMuse 邀请注册海报，可扫描二维码注册" width="1200" height="1772" /></a><figcaption>海报中的“喵币”为 QMuse 平台奖励，与本站查询点分别计算。点击海报可查看原图。</figcaption></figure>}
    <form onSubmit={event => void submit(event)} className="wt-gold-claim-form">
      <h3>提报领取奖励</h3>
      {account.session?.gold?.preview && <p className="calc-note">当前为隔离预览提报，审核发放仅影响预览查询点。</p>}
      <label htmlFor="wt-gold-reward-kind">提报项目</label>
      <select id="wt-gold-reward-kind" value={kind} disabled={busy} onChange={event => { setKind(event.target.value); setIdentifiers(""); setError(""); }}>{rules.map(item => <option key={item.id} value={item.id}>{item.title} · +{item.amount}</option>)}</select>
      <label htmlFor="wt-gold-reward-identifiers">{rule.identifier}（多个使用空格分隔）</label>
      <textarea id="wt-gold-reward-identifiers" value={identifiers} onChange={event => setIdentifiers(event.target.value)} maxLength={2000} rows={3} disabled={busy || !identity} autoCapitalize="off" spellCheck={false} placeholder={kind === "invite-registration" ? "U1234567890 U2345678901" : "填写应用 ID，多个使用空格分隔"} aria-describedby="wt-gold-id-help" />
      <p id="wt-gold-id-help" className="calc-note">UID：打开 QMuse 首页左下角头像，在账号菜单中复制 ID。应用 ID：打开作品编辑页，复制浏览器网址 qmuse.cn/app/ 后的数字。</p>
      <p className="calc-note">提报不立即到账。审核人员核验邀请关系、作品归属、应用类型及发布状态后发放；同一 UID 或作品不重复奖励。</p>
      {!identity ? <button type="button" onClick={() => void account.login().catch(failure => setError(failure instanceof Error ? failure.message : "登录失败"))}>登录后提报</button> : <button type="submit" disabled={busy || !identifiers.trim()}>{busy ? "正在提报…" : "提交人工审核"}</button>}
      {message && <output>{message}</output>}{error && <p role="alert">{error}</p>}
    </form>
    {account.session?.user?.isSuperAdmin && <p><a href={`https://orbit.mrtreasure.cc/wt-stats-api/admin/${endpoint}/ui`} target="_blank" rel="noopener noreferrer">审核提报（管理台） ↗</a></p>}
    {identity && <section className="wt-gold-claim-records"><div className="wt-gold-records-heading"><h3>我的提报</h3><button type="button" disabled={busy} onClick={() => { setRevision(value => value + 1); void account.refreshSession().catch(() => {}); }}>刷新记录与余额</button></div>
      {records?.identity !== identity ? <p>正在读取…</p> : !records.rows.length ? <p className="calc-note">暂无提报记录。</p> : <ul>{records.rows.map(item => <li key={item.id}><div><strong>{rules.find(value => value.id === item.kind)?.title ?? item.kind}</strong><span>{labels[item.status]} · {item.amount} 查询点</span></div><code>{item.external_id}</code>{item.review_note && <p>{item.review_note}</p>}</li>)}</ul>}
    </section>}
  </Modal>;
}
