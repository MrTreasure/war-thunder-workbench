import { t, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useState } from "react";
import "./query-points.css";
import { Modal } from "./Modal";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsRequest } from "./player-stats-api";
import goldenEagles from "../data/site-golden-eagles.json";
import poster from "./assets/qmuse-invite-fb8a5a8fc83ca7ee.png";

type Claim = {
  id: string;
  kind: string;
  external_id: string;
  amount: number;
  status: "pending" | "approved" | "rejected";
  review_note: string;
  created_at: string;
};
const rules = goldenEagles.qmuseRewards.rules;
const endpoint =
  import.meta.env.VITE_WT_GOLD_PREVIEW === "1" ? "gold-preview/gold-rewards" : "gold-rewards";
const labels = { pending: "待审核", approved: "已发放", rejected: "未通过" };
export function GoldAcquisitionDialog({ close }: { close: () => void }) {
  useLocale();
  const account = useWorkbenchAccount();
  const identity = account.user?.id;
  const [identifiers, setIdentifiers] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [records, setRecords] = useState<{ identity: string; rows: Claim[] } | null>(null);
  const [posterOpen, setPosterOpen] = useState(true);
  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    void statsRequest<{ claims: Claim[] }>(endpoint, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRecords({ identity, rows: data.claims });
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : t("提报记录读取失败"));
      });
    return () => controller.abort();
  }, [identity, revision]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !identity) return;
    const values = [...new Set(identifiers.trim().split(/\s+/).filter(Boolean))];
    if (
      !values.length ||
      values.length > 20 ||
      values.some((value) => !/^(?:U[0-9]{6,24}|[0-9]{6,32})$/.test(value))
    ) {
      setError(
        t("请填写 1 至 20 个 UID 或作品 ID，可混填，用空格分隔。UID 以 U 开头，作品 ID 只填数字。"),
      );
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await statsRequest(endpoint, { identifiers: values.join(" ") });
      setMessage(t("已提报 {0} 项，人工审核通过后发放。", [values.length]));
      setIdentifiers("");
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("提报失败，请重试"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("获取更多查询金鹰")}
      close={close}
      className="wt-query-credit-dialog wt-gold-acquisition"
    >
      <p className="calc-note">{localize(goldenEagles.notice)}</p>
      <div className="wt-gold-reward-rules">
        {rules.map((item) => (
          <section key={item.id}>
            <div>
              <h3>{localize(item.title)}</h3>
              <p>{localize(item.condition)}</p>
            </div>
            <strong>
              +{item.amount}
              <small>{t("查询点")}</small>
            </strong>
          </section>
        ))}
      </div>
      <div className="wt-gold-invite">
        <a
          className="wt-gold-invite-link"
          href={goldenEagles.qmuseRewards.inviteUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("通过邀请链接注册 QMuse ↗")}
        </a>
        <button
          type="button"
          onClick={() => setPosterOpen((value) => !value)}
          aria-expanded={posterOpen}
        >
          {posterOpen ? t("收起邀请海报") : t("查看邀请海报")}
        </button>
      </div>
      {posterOpen && (
        <figure className="wt-gold-poster">
          <a href={poster} target="_blank" rel="noopener noreferrer">
            <img
              src={poster}
              alt={t("QMuse 邀请注册海报，可扫描二维码注册")}
              width="1200"
              height="1772"
            />
          </a>
          <figcaption>
            {t("海报中的“喵币”为 QMuse 平台奖励，与本站查询点分别计算。点击海报可查看原图。")}
          </figcaption>
        </figure>
      )}
      <form onSubmit={(event) => void submit(event)} className="wt-gold-claim-form">
        <h3>{t("提报领取奖励")}</h3>
        {endpoint.startsWith("gold-preview/") && (
          <p className="calc-note">{t("当前为隔离预览提报，审核发放仅影响预览查询点。")}</p>
        )}
        <label htmlFor="wt-gold-reward-identifiers">
          {t("UID 或作品 ID（可混填，用空格分隔）")}
        </label>
        <textarea
          id="wt-gold-reward-identifiers"
          value={identifiers}
          onChange={(event) => setIdentifiers(event.target.value)}
          maxLength={2000}
          rows={3}
          disabled={busy || !identity}
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t("例如：U1234567890 1234567890")}
          aria-describedby="wt-gold-id-help"
        />
        <p id="wt-gold-id-help" className="calc-note">
          {t(
            "UID：打开 QMuse 首页左下角头像，在账号菜单中复制 ID。应用 ID：打开作品编辑页，复制浏览器网址 qmuse.cn/app/ 后的数字。",
          )}
        </p>
        <p className="calc-note">
          {t(
            "提报不立即到账。审核人员核验邀请关系、作品归属、应用类型及发布状态后发放；同一 UID 或作品不重复奖励。",
          )}
        </p>
        {!identity ? (
          <button
            type="button"
            onClick={() =>
              void account
                .login()
                .catch((failure) =>
                  setError(failure instanceof Error ? failure.message : t("登录失败")),
                )
            }
          >
            {t("登录后提报")}
          </button>
        ) : (
          <button type="submit" disabled={busy || !identifiers.trim()}>
            {busy ? t("正在提报…") : t("提交人工审核")}
          </button>
        )}
        {message && <output>{message}</output>}
        {error && <p role="alert">{error}</p>}
      </form>
      {account.user?.isSuperAdmin && (
        <p>
          <a
            href={`https://orbit.mrtreasure.cc/wt-stats-api/admin/${endpoint}/ui`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("审核提报（管理台） ↗")}
          </a>
        </p>
      )}
      {identity && (
        <section className="wt-gold-claim-records">
          <div className="wt-gold-records-heading">
            <h3>{t("我的提报")}</h3>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRevision((value) => value + 1);
                void account.refreshSession().catch(() => {});
              }}
            >
              {t("刷新记录与余额")}
            </button>
          </div>
          {records?.identity !== identity ? (
            <p>{t("正在读取…")}</p>
          ) : !records.rows.length ? (
            <p className="calc-note">{t("暂无提报记录。")}</p>
          ) : (
            <ul>
              {records.rows.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {localize(rules.find((value) => value.id === item.kind)?.title) ??
                        t("作品发布")}
                    </strong>
                    <span>
                      {localize(labels[item.status])}
                      {item.status === "approved" ? t(" · {0} 查询点", [item.amount]) : ""}
                    </span>
                  </div>
                  <code>{item.external_id}</code>
                  {item.review_note && <p>{item.review_note}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Modal>
  );
}
