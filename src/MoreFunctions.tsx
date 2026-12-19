import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link } from "@tanstack/react-router";
export function MoreFunctions() {
  useLocale();
  return (
    <section className="wt-more-page">
      <h2>{t("更多功能")}</h2>
      <div>
        <Link to="/silver-crate">
          {t("模拟开箱")}<span>{t("查看奖池、概率与中奖记录 →")}</span>
        </Link>
        <Link to="/valuation-leaderboard">
          {t("估值排行榜")}
          <span>{t("查看玩家排名与公开载具收藏 →")}</span>
        </Link>
        <Link to="/lineups/lobby">
          {t("出击队列")}
          <span>{t("管理编队与浏览大厅 →")}</span>
        </Link>
        <Link to="/maps">
          {t("陆战地图")}
          <span>{t("查看地图与规划路线 →")}</span>
        </Link>
        <Link to="/training">
          {t("AI训练")}
          <span>{t("CAS训练、空战训练与地图任务列表")}</span>
        </Link>
        <Link to="/loadouts">
          {t("模拟挂载")}
          <span>{t("选择武器与管理方案 →")}</span>
        </Link>
        <Link to="/weakpoints">
          {t("坦克弱点")}
          <span>{t("查看已整理的载具弱点 →")}</span>
        </Link>
        <Link to="/buying">
          {t("什么值得买")}
          <span>{t("查看载具榜单与智能推荐 →")}</span>
        </Link>
      </div>
    </section>
  );
}
