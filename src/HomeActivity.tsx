import { getLocale } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { t, localize } from "./i18n/core";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsQueryHistory } from "./player-stats-api";
import { homeQueryQuota, homeRecentQueries } from "./home-activity-model";
import { GameIcon } from "./components/GameIcon";
import goldenEagles from "../data/site-golden-eagles.json";
import { PlayerAvatar } from "./PlayerAvatar";
import { QueryPointsBalance } from "./QueryPointsBalance";
import { GoldAcquisitionDialog } from "./GoldAcquisitionDialog";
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
  useLocale();
  const { session } = useWorkbenchAccount();
  const [history, setHistory] = useState(statsQueryHistory);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [acquisitionOpen, setAcquisitionOpen] = useState(false);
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
        {localize(
          initializing ? (
            <p className="wt-home-empty">{t("正在恢复账号…")}</p>
          ) : recent.length ? (
            <ul>
              {localize(
                recent.map((item) => (
                  <li key={item.uid}>
                    <PlayerAvatar
                      url={item.avatar}
                      name={item.nickname}
                      frameKey={item.avatarFrameKey}
                    />
                    <div className="wt-home-recent-identity">
                      <strong>{localize(item.nickname)}</strong>
                      <span>
                        UID {localize(item.uid)} ·{localize(" ")}
                        {localize(
                          item.collectedAt
                            ? `采集于 ${new Date(item.collectedAt).toLocaleString(getLocale())}`
                            : "采集时间未知",
                        )}
                      </span>
                    </div>
                    <Link to="/stats" search={item.restore || {}} preload={false}>
                      {localize(item.restore ? "查看详情" : "前往查询")}
                    </Link>
                  </li>
                )),
              )}
            </ul>
          ) : (
            <p className="wt-home-empty">
              {t("本机还没有保存的查询记录。前往战绩查询，查询后可在这里继续查看。")}
            </p>
          ),
        )}
        <p className="wt-home-activity-note">
          {t("最多展示本机最近4条记录；查看已有记录不发起新查询，记录失效后请手动查询。")}
        </p>
      </section>
      <section className="wt-home-section" aria-labelledby="wt-home-quota-title">
        <header>
          <h3 id="wt-home-quota-title">
            <GameIcon name="crew" />
            {t("站内金鹰")}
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
                    : quota.creditRemaining.toLocaleString(getLocale())
              }
            />
          </button>
        </div>
        <p className="wt-home-activity-note">{localize(goldenEagles.notice)}</p>
        {session?.gold?.preview && (
          <p className="wt-home-activity-note">{t("预览查询点独立记录，不影响正式账号余额。")}</p>
        )}
        <button type="button" onClick={() => setAcquisitionOpen(true)}>
          {t("获取更多查询金鹰")}
        </button>
      </section>
      {acquisitionOpen && <GoldAcquisitionDialog close={() => setAcquisitionOpen(false)} />}
      {quotaOpen && quota && session && (
        <Modal title={t("站内金鹰说明")} close={() => setQuotaOpen(false)}>
          <div className="wt-home-activity-explanation">
            <p>{localize(goldenEagles.notice)}</p>
            {quota && (
              <>
                <h3>{t("可用查询点")}</h3>
                <p>
                  {quota.creditRemaining === null
                    ? t("当前账号金鹰不限。")
                    : t("可用查询点 {0}，已用 {1} 金鹰，处理中预占 {2} 金鹰。", [
                        quota.creditRemaining,
                        session.credits?.used ?? 0,
                        session.credits?.reserved ?? 0,
                      ])}
                </p>
                {quota.queryCost != null && quota.queryCost > 0 && (
                  <p>
                    {t(
                      "每次新查询消耗 {0} 金鹰。战报、估值等功能共用金鹰余额；缓存命中不扣金鹰。",
                      [quota.queryCost],
                    )}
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
