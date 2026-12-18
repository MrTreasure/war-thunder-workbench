import { Link } from "@tanstack/react-router";
export function MoreFunctions() {
  return (
    <section className="wt-more-page">
      <h2>更多功能</h2>
      <div>
        <Link to="/silver-crate">
          模拟开箱<span>查看奖池、概率与中奖记录 →</span>
        </Link>
        <Link to="/valuation-leaderboard">
          估值排行榜<span>查看玩家排名与公开载具收藏 →</span>
        </Link>
        <Link to="/lineups/lobby">
          出击队列<span>管理编队与浏览大厅 →</span>
        </Link>
        <Link to="/maps">
          陆战地图<span>查看地图与规划路线 →</span>
        </Link>
        <Link to="/training">
          AI训练<span>CAS训练、空战训练与地图任务列表</span>
        </Link>
        <Link to="/loadouts">
          模拟挂载<span>选择武器与管理方案 →</span>
        </Link>
        <Link to="/weakpoints">
          坦克弱点<span>查看已整理的载具弱点 →</span>
        </Link>
        <Link to="/buying">
          什么值得买<span>查看载具榜单与智能推荐 →</span>
        </Link>
      </div>
    </section>
  );
}
