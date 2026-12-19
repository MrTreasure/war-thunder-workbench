import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import training from "../data/air-training.json";
import policies from "../data/air-ai-policies.json";
import { Route } from "./routes/_workbench.training_.$mode.$mapId";
import { TrainingMissionLinks } from "./components/TrainingMissionLinks";
import { TrainingAircraft } from "./TrainingAircraft";
import "./cas-training.css";

export function AirTraining() {
  useLocale();
  const { mode, mapId } = Route.useParams();
  if (mode !== training.module || mapId !== training.mapId) {
    return (
      <main className="wt-cas-page">
        <h2>{t("未找到训练地图")}</h2>
        <Link className="wt-cas-text-link" to="/training/" search={{ mode: "air" }}>
          {t("返回AI训练列表")}
        </Link>
      </main>
    );
  }
  return <AirTrainingDetail />;
}

function AirTrainingDetail() {
  const [difficulty, setDifficulty] = useState(training.defaultDifficulty);
  const task = training.tasks.find((task) => task.id === difficulty) ?? training.tasks[0];
  const policy = Object.entries(policies.profiles).find(([id]) => id === task.id)?.[1];

  return (
    <main className="wt-cas-page" aria-labelledby="air-training-title">
      <header className="wt-cas-heading">
        <Link className="wt-cas-back" to="/training/" search={{ mode: "air" }}>
          {t("返回AI训练列表")}
        </Link>
        <h2 id="air-training-title">{t("{0} · 空战训练", [t(training.map)])}</h2>
        <p>{t(training.summary)}</p>
      </header>
      <p className="wt-cas-status">
        {t("试飞候选。")}
        {t(training.runtimeNote)}
      </p>
      <section className="wt-cas-panel" aria-labelledby="air-strength-title">
        <h3 id="air-strength-title">{t("选择训练强度")}</h3>
        <fieldset className="wt-cas-difficulties">
          <legend className="wt-cas-sr-only">{t("空战训练强度")}</legend>
          {training.tasks.map((item) => (
            <label
              key={item.id}
              className={`wt-cas-difficulty${item.id === task.id ? " is-selected" : ""}`}
            >
              <input
                type="radio"
                name="air-difficulty"
                checked={item.id === task.id}
                value={item.id}
                onChange={() => setDifficulty(item.id)}
              />
              <span>{t(item.label)}</span>
            </label>
          ))}
        </fieldset>
        <p className="wt-cas-description">{t(task.description)}</p>
        {policy && (
          <dl className="wt-cas-forces">
            <div>
              <dt>{t("敌机")}</dt>
              <dd>
                {t("{0}架", [policy.enemyCount])}{" "}
                <a
                  className="wt-cas-text-link"
                  href={training.opponent.wikiURL}
                  target="_blank"
                  rel="noreferrer"
                >
                  {training.opponent.label}
                </a>
              </dd>
            </div>
            <div>
              <dt>{t("原生挂载")}</dt>
              <dd>
                {t("每架")}
                {training.opponent.missilesPerAircraft}
                {t("枚")}
                {training.opponent.weapon}
              </dd>
            </div>
            <div>
              <dt>{t("允许交战")}</dt>
              <dd>
                {t("计时开始后")}
                {policy.releaseSeconds.join("／")} {t("秒")}
              </dd>
            </div>
            <div>
              <dt>{t("存活练习时长")}</dt>
              <dd>{t("{0}秒", [policy.survivalSeconds])}</dd>
            </div>
          </dl>
        )}
        <TrainingMissionLinks
          missionURL={task.url}
          zipURL={training.zipURL}
          label={t(task.label)}
        />
      </section>
      <div className="wt-cas-instructions">
        <section className="wt-cas-panel" aria-labelledby="air-start-title">
          <h3 id="air-start-title">{t("在游戏内启动")}</h3>
          <ol>
            {training.steps.map((step) => (
              <li key={step}>{t(step)}</li>
            ))}
          </ol>
          <a
            className="wt-cas-text-link"
            href={training.eligibilityURL}
            target="_blank"
            rel="noreferrer"
          >
            {t("官方任务加载说明")}
          </a>
        </section>
        <section className="wt-cas-panel" aria-labelledby="air-rules-title">
          <h3 id="air-rules-title">{t("训练规则")}</h3>
          <ul>
            {training.rules.map((rule) => (
              <li key={rule}>{t(rule)}</li>
            ))}
          </ul>
        </section>
      </div>
      <TrainingAircraft mode="air" />
      <details className="wt-cas-panel">
        <summary>{t("场景来源")}</summary>
        <ul>
          {training.evidence.map((source) => (
            <li key={source.url}>
              <a className="wt-cas-text-link" href={source.url} target="_blank" rel="noreferrer">
                {t(source.label)}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </main>
  );
}
