import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsQueryHistory } from "./player-stats-api";
import { homeQueryQuota, homeRecentQueries } from "./home-activity-model";
import { GameIcon } from "./components/GameIcon";
import goldenEagles from "../data/site-golden-eagles.json";
import { PlayerAvatar } from "./PlayerAvatar";
import { Modal } from "./Modal";
import "./home-activity.css";

/** Uses the existing browser history; record access is rechecked by the stats restore route. */
export function HomeActivity() {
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
            本机最近战绩
          </h3>
          <Link to="/stats" search={{}} preload={false}>
            战绩查询 →
          </Link>
        </header>
        {initializing ? (
          <p className="wt-home-empty">正在恢复账号…</p>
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
                      : "采集时间未知"}
                  </span>
                </div>
                <Link to="/stats" search={item.restore || {}} preload={false}>
                  {item.restore ? "查看详情" : "前往查询"}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="wt-home-empty">
            本机还没有保存的查询记录。前往战绩查询，查询后可在这里继续查看。
          </p>
        )}
        <p className="wt-home-activity-note">
          最多展示本机最近4条记录；查看已有记录不发起新查询，记录失效后请手动查询。
        </p>
      </section>
      <section className="wt-home-section" aria-labelledby="wt-home-quota-title">
        <header>
          <h3 id="wt-home-quota-title">
            <GameIcon name="crew" />
            站内金鹰
          </h3>
        </header>
        <div className="wt-home-activity-balances">
          <button
            type="button"
            className="wt-home-activity-quota"
            disabled={!quota || initializing}
            onClick={() => setQuotaOpen(true)}
          >
            <span>可用金鹰</span>
            <strong>
              {initializing || !quota
                ? "读取中…"
                : quota.creditRemaining === null
                  ? "不限"
                  : `${quota.creditRemaining.toLocaleString("zh-CN")} 金鹰`}
            </strong>
          </button>
        </div>
        <p className="wt-home-activity-note">
          {goldenEagles.notice}
        </p>
        {session?.user && session.gold?.enabled && <p className="wt-home-activity-note">
          每日赠送 {session.gold.dailyGrant} 金鹰，{session.gold.grantedToday ? "今日已到账" : "今日待领取"}。
          {session.gold.cumulative ? "未使用金鹰可累积。" : "每日赠送部分到期后清零。"}
        </p>}
        {session?.gold?.preview && <p className="wt-home-activity-note">预览金鹰独立记录，不影响正式账号余额。</p>}
        <div className="wt-home-activity-rewards">
          <strong>金鹰获取</strong>
          <p>注册用户一次性赠送{goldenEagles.registrationGrant}金鹰，按北京时间每天首次访问赠送{goldenEagles.dailyVisitGrant}金鹰，未用完可累积。</p>
          <p>绑定小黑盒账号，增加20金鹰；绑定游戏角色账号，增加10金鹰。</p>
          <p>绑定奖励一次性发放，解绑重绑不重复领取。是否到账以当前账号实际余额为准。</p>
          <p>小黑盒绑定请打开右上角账号菜单；游戏角色绑定请在对应玩家战绩页操作。</p>
        </div>
      </section>
      {quotaOpen && quota && session && (
        <Modal title="站内金鹰说明" close={() => setQuotaOpen(false)}>
          <div className="wt-home-activity-explanation">
            <p>{goldenEagles.notice}</p>
            {quota && (
              <>
                <h3>金鹰余额</h3>
                <p>
                  {quota.creditRemaining === null
                    ? "当前账号金鹰不限。"
                    : `当前可用 ${quota.creditRemaining} 金鹰，已用 ${session.credits?.used ?? 0} 金鹰，处理中预占 ${session.credits?.reserved ?? 0} 金鹰。`}
                </p>
                {quota.queryCost != null && quota.queryCost > 0 && (
                  <p>
                    每次新查询消耗 {quota.queryCost} 金鹰。战报、估值等功能共用金鹰余额；缓存命中不扣金鹰。
                  </p>
                )}
              </>
            )}
            <p>绑定小黑盒奖励20金鹰，绑定游戏角色奖励10金鹰；奖励说明不代表当前账号已领取。</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
