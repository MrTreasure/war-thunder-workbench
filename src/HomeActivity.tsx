import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsQueryHistory } from "./player-stats-api";
import { homeQueryQuota, homeRecentQueries } from "./home-activity-model";
import { GameIcon } from "./components/GameIcon";
import goldenEagles from "../data/site-golden-eagles.json";
import { PlayerAvatar } from "./PlayerAvatar";
import { QueryPointsBalance, RedTicketAmount } from "./QueryPointsBalance";
import { Modal } from "./Modal";
import "./home-activity.css";

/** Uses the existing browser history; record access is rechecked by the stats restore route. */
export function HomeActivity() {
  useLocale();
  const { session, initializing, identityVersion } = useWorkbenchAccount();
  return (
    <HomeActivityContent
      key={`${identityVersion}:${session?.user?.id || "guest"}`}
      initializing={initializing}
    />
  );
}
function HomeActivityContent({ initializing }: { initializing: boolean }) {
  const { session } = useWorkbenchAccount();
  const [history, setHistory] = useState(statsQueryHistory);
  const [quotaOpen, setQuotaOpen] = useState(false);
  useEffect(() => {
    const read = () => setHistory(statsQueryHistory());
    window.addEventListener("storage", read);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  const recent = homeRecentQueries(history);
  const quota = homeQueryQuota(session);
  return (
    <div className="wt-home-activity">
      <section className="wt-home-section" aria-labelledby="wt-home-recent-title">
        <header>
          <h3 id="wt-home-recent-title">
            <GameIcon name="details" />
            {t("本机最近战绩")}
          </h3>
          <Link to="/stats" search={{}} preload={false}>
            {t("战绩查询 →")}
          </Link>
        </header>
        {initializing ? (
          <p className="wt-home-empty">{t("正在恢复账号…")}</p>
        ) : recent.length ? (
          <ul>
            {recent.map((item) => (
              <li key={item.uid}>
                <PlayerAvatar
                  url={item.avatar}
                  name={item.nickname}
                  frameKey={item.avatarFrameKey}
                />
                <div className="wt-home-recent-identity">
                  <strong>{item.nickname}</strong>
                  <span>
                    UID {item.uid} ·{" "}
                    {item.collectedAt
                      ? `采集于 ${new Date(item.collectedAt).toLocaleString("zh-CN")}`
                      : t("采集时间未知")}
                  </span>
                </div>
                <Link to="/stats" search={item.restore || {}} preload={false}>
                  {item.restore ? t("查看详情") : t("前往查询")}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wt-home-empty">
            {t("本机还没有保存的查询记录。前往战绩查询，查询后可在这里继续查看。")}
          </p>
        )}
        <p className="wt-home-activity-note">
          {t("最多展示本机最近4条记录；查看已有记录不发起新查询，记录失效后请手动查询。")}
        </p>
      </section>
      <section className="wt-home-section" aria-labelledby="wt-home-quota-title">
        <header>
          <h3 id="wt-home-quota-title">
            <GameIcon name="crew" />
            {t("红票")}
          </h3>
        </header>
        <div className="wt-home-activity-balances">
          <button
            type="button"
            className="wt-home-activity-quota"
            disabled={!quota || initializing}
            onClick={() => setQuotaOpen(true)}
          >
            <QueryPointsBalance
              value={
                initializing || !quota
                  ? t("读取中…")
                  : quota.creditRemaining === null
                    ? t("不限")
                    : quota.creditRemaining.toLocaleString("zh-CN")
              }
            />
          </button>
        </div>
        <p className="wt-home-activity-note">{goldenEagles.notice}</p>
        {session?.gold?.enabled && (
          <p className="wt-home-activity-note">
            {t("每日首次登录访问赠送")}
            <RedTicketAmount value={goldenEagles.dailyVisitGrant} />
            {t("，未用完可累计。")}
          </p>
        )}
        {session?.gold?.preview && (
          <p className="wt-home-activity-note">{t("预览红票独立记录，不影响正式账号余额。")}</p>
        )}
        <Link className="wt-red-tickets-cta" to="/red-tickets" preload={false}>
          {t("获取更多红票 →")}
        </Link>
      </section>
      {quotaOpen && quota && session && (
        <Modal title={t("红票说明")} close={() => setQuotaOpen(false)}>
          <div className="wt-home-activity-explanation">
            <p>{goldenEagles.notice}</p>
            {quota && (
              <>
                <h3>{t("可用红票")}</h3>
                <p>
                  {quota.creditRemaining === null ? (
                    t("当前账号红票不限。")
                  ) : (
                    <>
                      {t("可用")}
                      <RedTicketAmount value={quota.creditRemaining} />
                      {t("，已用")}
                      <RedTicketAmount value={session.credits?.used ?? 0} />
                      {t("，处理中预占")}
                      <RedTicketAmount value={session.credits?.reserved ?? 0} />。
                    </>
                  )}
                </p>
                {quota.creditRemaining !== null &&
                  quota.queryCost != null &&
                  quota.queryCost > 0 && (
                    <p>
                      {t("每次新查询消耗")}
                      <RedTicketAmount value={quota.queryCost} />
                      {t("。战报、估值等功能共用红票余额；缓存命中不扣红票。")}
                    </p>
                  )}
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
