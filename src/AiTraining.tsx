import { Link } from "@tanstack/react-router";
import training from "../data/cas-training.json";
import { Route } from "./routes/_workbench.training.index";
import "./cas-training.css";

export function AiTraining() {
  const { mode = "cas" } = Route.useSearch();
  const available = mode === training.module && training.tasks.length > 0;

  return (
    <main className="wt-cas-page" aria-labelledby="ai-training-title">
      <header className="wt-cas-heading">
        <h2 id="ai-training-title">AI训练</h2>
        <p>先选训练科目与地图，再查看任务规则、飞机参考和启动方式。</p>
      </header>
      <nav className="wt-ai-modes" aria-label="训练科目">
        <Link
          to="/training/"
          search={{ mode: "cas" }}
          aria-current={mode === "cas" ? "page" : undefined}
        >
          CAS训练
        </Link>
        <Link
          to="/training/"
          search={{ mode: "air" }}
          aria-current={mode === "air" ? "page" : undefined}
        >
          空战训练
        </Link>
      </nav>
      <section className="wt-ai-map-list" aria-labelledby="ai-training-list-title">
        <h3 id="ai-training-list-title">{mode === "cas" ? "CAS训练地图" : "空战训练地图"}</h3>
        {available ? (
          <article className="wt-ai-map-entry">
            <div>
              <h4>
                <Link
                  to="/training/$mode/$mapId"
                  params={{ mode: training.module, mapId: training.mapId }}
                >
                  {training.map}
                </Link>
              </h4>
              <p>{training.listDescription}</p>
              <span className="wt-ai-map-meta">
                {training.teamSize} 对 {training.teamSize}（含防空） · {training.tasks.length}档强度
                · 待游戏内试飞
              </span>
            </div>
            <Link
              className="wt-ai-map-open"
              to="/training/$mode/$mapId"
              params={{ mode: training.module, mapId: training.mapId }}
            >
              进入地图详情
            </Link>
          </article>
        ) : (
          <div className="wt-ai-empty">
            <h4>{mode === "air" ? "空战训练正在研究" : "暂无可试用的CAS任务"}</h4>
            <p>
              {mode === "air"
                ? "计划练习历史空战打AI与导弹躲避，目前暂无可试用的地图任务。"
                : "地图任务准备好后会显示在这里。"}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
