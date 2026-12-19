import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { QueryPointsBalance, RedTicketAmount } from "./QueryPointsBalance";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsGoldBalanceLabel, statsRequest } from "./player-stats-api";
import goldenEagles from "../data/site-golden-eagles.json";
import poster from "./assets/qmuse-invite-fb8a5a8fc83ca7ee.png";
import "./red-tickets-page.css";

type Claim = {
  id: string;
  kind: string;
  external_id: string;
  amount: number;
  status: "pending" | "approved" | "rejected";
  review_note: string;
};
const rules = goldenEagles.qmuseRewards.rules;
const preview = import.meta.env.VITE_WT_GOLD_PREVIEW === "1";
const endpoint = preview ? "gold-preview/gold-rewards" : "gold-rewards";
const labels = { pending: "待审核", approved: "已发放", rejected: "未通过" };

export function RedTicketsPage() {
  useLocale();
  const account = useWorkbenchAccount();
  return (
    <main className="wt-red-tickets-page">
      <header className="wt-red-tickets-header">
        <div>
          <Link to="/home" preload={false}>
            {t("← 我的工作台")}
          </Link>
          <h2>{t("获取更多红票")}</h2>
          <p>{goldenEagles.notice}</p>
        </div>
        {account.user && <QueryPointsBalance value={statsGoldBalanceLabel(account.session)} />}
      </header>
      <section className="wt-red-tickets-daily" aria-labelledby="wt-red-tickets-daily-title">
        <div>
          <h3 id="wt-red-tickets-daily-title">{t("每日登录赠送")}</h3>
          <p>{t("当天首次登录自动到账，未用完可累计。")}</p>
        </div>
        <strong>
          <RedTicketAmount value={`+${goldenEagles.dailyVisitGrant}`} />
        </strong>
      </section>
      <section aria-labelledby="wt-ticket-rewards-title">
        <h3 id="wt-ticket-rewards-title">{t("QMuse 活动奖励")}</h3>
        <ul className="wt-red-tickets-rewards">
          {rules.map((rule) => (
            <li key={rule.id}>
              <strong>
                <RedTicketAmount value={`+${rule.amount}`} />
              </strong>
              <h4>{rule.title}</h4>
              <p>{rule.condition}</p>
            </li>
          ))}
        </ul>
      </section>
      <div className="wt-red-tickets-workspace">
        <RewardClaims key={`${account.identityVersion}:${account.user?.id ?? "guest"}`} />
        <section className="wt-red-tickets-invitation" aria-labelledby="wt-ticket-invite-title">
          <h3 id="wt-ticket-invite-title">{t("QMuse 邀请入口")}</h3>
          <p>
            {t("扫码注册，或使用")}{" "}
            <a
              className="wt-red-tickets-link"
              href={goldenEagles.qmuseRewards.inviteUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("QMuse 邀请链接 ↗")}
            </a>
            。
          </p>
          <figure>
            <a href={poster} target="_blank" rel="noopener noreferrer">
              <img
                src={poster}
                alt={t("QMuse 邀请注册海报，内含注册二维码")}
                width="1200"
                height="1772"
              />
            </a>
            <figcaption>{t("海报中的喵币与本站红票分别计算。")}</figcaption>
          </figure>
        </section>
      </div>
    </main>
  );
}

function RewardClaims() {
  const account = useWorkbenchAccount();
  const identity = account.user?.id;
  const [identifiers, setIdentifiers] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [revision, setRevision] = useState(0);
  const [records, setRecords] = useState<Claim[]>();
  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    void statsRequest<{ claims: Claim[] }>(endpoint, undefined, controller.signal).then(
      ({ claims }) => {
        if (!controller.signal.aborted) {
          setRecords(claims ?? []);
          setReadError("");
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setReadError(failure instanceof Error ? failure.message : "提报记录读取失败");
      },
    );
    return () => controller.abort();
  }, [identity, revision]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !identity) return;
    const values = [...new Set(identifiers.trim().split(/\s+/).filter(Boolean))];
    if (
      !values.length ||
      values.length > 20 ||
      values.some((value) => !/^(?:U[0-9]{6,24}|[0-9]{6,32})$/.test(value))
    ) {
      setError("请填写 1 至 20 个 UID 或作品 ID，用空格分隔。UID 以 U 开头，作品 ID 只填数字。");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await statsRequest(endpoint, { identifiers: values.join(" ") });
      setMessage(`已提报 ${values.length} 项，审核通过后发放。`);
      setIdentifiers("");
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "提报失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wt-red-tickets-claims">
      <form onSubmit={(event) => void submit(event)} className="wt-red-tickets-form">
        <h3>{t("提交领奖申请")}</h3>
        {preview && <p>{t("隔离预览：审核发放仅影响预览余额。")}</p>}
        <label htmlFor="wt-ticket-identifiers">{t("QMuse UID 或作品 ID")}</label>
        <textarea
          id="wt-ticket-identifiers"
          value={identifiers}
          onChange={(event) => setIdentifiers(event.currentTarget.value)}
          maxLength={2000}
          rows={3}
          disabled={busy || !identity}
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t("例如：U1234567890 1234567890")}
          aria-describedby="wt-ticket-identifiers-help"
        />
        <p id="wt-ticket-identifiers-help">
          {t(
            "可混填，用空格分隔。UID 可在 QMuse 账号菜单复制；作品 ID 是编辑页网址中 qmuse.cn/app/ 后的数字。",
          )}
        </p>
        <p>{t("人工核验邀请关系、作品归属及发布状态，同一 UID 或作品不重复发放。")}</p>
        {identity ? (
          <button type="submit" disabled={busy || !identifiers.trim()}>
            {busy ? t("提交中…") : t("提交人工审核")}
          </button>
        ) : (
          <button
            type="button"
            disabled={account.initializing}
            onClick={() =>
              void account
                .login()
                .catch((failure: unknown) =>
                  setError(failure instanceof Error ? failure.message : t("登录失败")),
                )
            }
          >
            {account.initializing ? t("正在读取登录状态…") : t("登录后提报")}
          </button>
        )}
        {message && <output>{message}</output>}
        {error && <p role="alert">{error}</p>}
      </form>
      {identity && (
        <section className="wt-red-tickets-records" aria-labelledby="wt-ticket-history-title">
          <header>
            <h3 id="wt-ticket-history-title">{t("我的提报")}</h3>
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
          </header>
          {readError ? (
            <p role="alert">{readError}</p>
          ) : !records ? (
            <output>{t("正在读取提报…")}</output>
          ) : !records.length ? (
            <p>{t("暂无提报记录。")}</p>
          ) : (
            <ul>
              {records.map((record) => (
                <li key={record.id}>
                  <div>
                    <strong>
                      {rules.find((rule) => rule.id === record.kind)?.title ?? t("作品发布")}
                    </strong>
                    <span>
                      {labels[record.status]}
                      {record.status === "approved" && (
                        <>
                          {" "}
                          · <RedTicketAmount value={record.amount} />
                        </>
                      )}
                    </span>
                  </div>
                  <code>{record.external_id}</code>
                  {record.review_note && <p>{record.review_note}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
