import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link } from "@tanstack/react-router";
import catalog from "../data/ai-training-catalog.json";
import { Route } from "./routes/_workbench.training.index";
import "./cas-training.css";

export function AiTraining() {
  useLocale();
  const { mode = "cas" } = Route.useSearch();
  const maps = catalog.maps.filter((map) => map.mode === mode && map.status === "candidate");

  return (
    <main className="wt-cas-page" aria-labelledby="ai-training-title">
      <header className="wt-cas-heading">
        <h2 id="ai-training-title">{t("AI训练")}</h2>
        <p>{t("先选训练科目与地图，再查看任务规则、飞机参考和启动方式。")}</p>
      </header>
      <nav className="wt-ai-modes" aria-label={t("训练科目")}>
        <Link
          to="/training/"
          search={{ mode: "cas" }}
          aria-current={mode === "cas" ? "page" : undefined}
        >
          {t("CAS训练")}
        </Link>
        <Link
          to="/training/"
          search={{ mode: "air" }}
          aria-current={mode === "air" ? "page" : undefined}
        >
          {t("空战训练")}
        </Link>
      </nav>
      <section className="wt-ai-map-list" aria-labelledby="ai-training-list-title">
        <h3 id="ai-training-list-title">{mode === "cas" ? t("CAS训练地图") : t("空战训练地图")}</h3>
        {maps.length ? (
          maps.map((map) => (
            <article key={`${map.mode}/${map.id}`} className="wt-ai-map-entry">
              <div>
                <h4>
                  <Link to="/training/$mode/$mapId" params={{ mode: map.mode, mapId: map.id }}>
                    {t(map.name)}
                  </Link>
                </h4>
                <p>{t(map.description)}</p>
                <span className="wt-ai-map-meta">
                  {map.metadata.map((value) => t(value)).join(" · ")}
                </span>
              </div>
              <Link
                className="wt-ai-map-open"
                to="/training/$mode/$mapId"
                params={{ mode: map.mode, mapId: map.id }}
              >
                {t("进入地图详情")}
              </Link>
            </article>
          ))
        ) : (
          <div className="wt-ai-empty">
            <h4>{mode === "air" ? t("空战训练正在研究") : t("暂无可试用的CAS任务")}</h4>
            <p>
              {mode === "air"
                ? t("计划练习历史空战打AI与导弹躲避，目前暂无可试用的地图任务。")
                : t("地图任务准备好后会显示在这里。")}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
