import { useState } from "react";
import { Link } from "@tanstack/react-router";
import training from "../data/cas-training.json";
import aiPolicies from "../data/cas-ai-policies.json";
import { TrainingMissionLinks } from "./components/TrainingMissionLinks";
import { Route as DetailRoute } from "./routes/_workbench.training_.$mode.$mapId";
import { TrainingAircraft } from "./TrainingAircraft";
import "./cas-training.css";

export function CasTraining() {
  const { mode, mapId } = DetailRoute.useParams();
  if (mode !== training.module || mapId !== training.mapId) {
    return (
      <main className="wt-cas-page" aria-labelledby="cas-missing-title">
        <header className="wt-cas-heading">
          <h2 id="cas-missing-title">未找到训练地图</h2>
        </header>
        <p className="wt-cas-description">这个训练模式或地图暂无可用任务，请返回列表选择。</p>
        <Link
          className="wt-cas-text-link"
          to="/training/"
          search={{ mode: mode === "air" ? "air" : "cas" }}
        >
          返回AI训练列表
        </Link>
      </main>
    );
  }
  return <CasTrainingDetail />;
}

function CasTrainingDetail() {
  const [difficulty, setDifficulty] = useState(training.defaultDifficulty);
  const task = training.tasks.find((item) => item.id === difficulty) ?? training.tasks[0];
  const policy = Object.entries(aiPolicies.profiles).find(([id]) => id === task.id)?.[1];

  return (
    <main className="wt-cas-page" aria-labelledby="cas-title">
      <header className="wt-cas-heading">
        <Link className="wt-cas-back" to="/training/" search={{ mode: "cas" }}>
          返回AI训练列表
        </Link>
        <h2 id="cas-title">{training.map} · CAS训练</h2>
        <p>{training.summary}</p>
      </header>

      <p className="wt-cas-status">
        任务候选，尚未在游戏内试飞。已完成文件检查，实际出生、推进、交火与防空表现待试用。
      </p>

      <section className="wt-cas-panel" aria-labelledby="cas-mission-title">
        <h3 id="cas-mission-title">选择训练强度</h3>
        <fieldset className="wt-cas-difficulties">
          <legend className="wt-cas-sr-only">任务难度</legend>
          {training.tasks.map((item) => (
            <label
              key={item.id}
              className={`wt-cas-difficulty${item.id === task.id ? " is-selected" : ""}`}
            >
              <input
                type="radio"
                name="cas-difficulty"
                value={item.id}
                checked={item.id === task.id}
                onChange={() => setDifficulty(item.id)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </fieldset>
        <p className="wt-cas-description">{task.description}</p>
        <dl className="wt-cas-forces">
          <div>
            <dt>友军地面编组 · 共{task.friendlyTotal}辆</dt>
            <dd>
              {task.friendlyComposition}
              {task.friendlyReserve > 0 && (
                <span className="wt-cas-force-reserve">其中{task.friendlyReserve}辆在后续出击</span>
              )}
            </dd>
          </div>
          <div>
            <dt>敌军地面编组 · 共{task.enemyTotal}辆</dt>
            <dd>
              {task.enemyComposition}
              {task.enemyReserve > 0 && (
                <span className="wt-cas-force-reserve">其中{task.enemyReserve}辆在后续出击</span>
              )}
            </dd>
          </div>
          <div>
            <dt>友军防空</dt>
            <dd>{task.friendlyDefense}</dd>
          </div>
          <div>
            <dt>敌军防空</dt>
            <dd>{task.enemyDefense}</dd>
          </div>
          {(task.friendlyReserve > 0 || task.enemyReserve > 0) && (
            <div>
              <dt>后续出击时间</dt>
              <dd>开局{task.reserveAfterSeconds}秒后</dd>
            </div>
          )}
        </dl>

        <TrainingMissionLinks missionURL={task.url} zipURL={training.zipURL} label={task.label} />
      </section>

      {policy && (
        <section className="wt-cas-panel" aria-labelledby="cas-tactics-title">
          <h3 id="cas-tactics-title">{task.label}档 AI策略</h3>
          <p className="wt-cas-description">{training.aiStrategy.overview}</p>
          <dl className="wt-cas-forces">
            <div>
              <dt>三组计划投入时间</dt>
              <dd>开局后 {policy.releaseSeconds.join("／")} 秒，组内另有错时</dd>
            </div>
            <div>
              <dt>推进路线</dt>
              <dd>
                {policy.sideObjectives
                  ? "部分小组经原生 A／C 区域再向 B 推进"
                  : "分组直接向 B 推进"}
              </dd>
            </div>
            <div>
              <dt>减员后重整</dt>
              <dd>
                {policy.regroupEnabled
                  ? `本组损失 ${policy.regroupLossThreshold} 辆坦克后，短停 ${policy.regroupSeconds} 秒；每组最多一次`
                  : "此档不启用"}
              </dd>
            </div>
            <div>
              <dt>反夺点</dt>
              <dd>
                对方连续独占 B 达 {policy.recaptureHoldSeconds} 秒，机动／支援组可一次提前投入或转向
                B
              </dd>
            </div>
          </dl>
          <ul>
            {training.aiStrategy.features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
          <p className="wt-cas-hint">{training.aiStrategy.parameterNote}</p>
          <details>
            <summary>GitHub 设计参考</summary>
            <ul>
              {training.aiStrategy.sources.map((source) => (
                <li key={source.url}>
                  <a
                    className="wt-cas-text-link"
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {source.label}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <div className="wt-cas-instructions">
        <section className="wt-cas-panel" aria-labelledby="cas-start-title">
          <h3 id="cas-start-title">在游戏内启动</h3>
          <ol>
            {training.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <a
            className="wt-cas-text-link"
            href={training.eligibilityURL}
            target="_blank"
            rel="noreferrer"
          >
            查看官方URL任务账号资格与说明 ↗
          </a>
        </section>
        <section className="wt-cas-panel" aria-labelledby="cas-rules-title">
          <h3 id="cas-rules-title">地面战局规则</h3>
          <ul>
            {training.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <p className="wt-cas-hint">
            占点使用任务自定义区域判定。载具采用正常属性，不增加推力、无敌或无限补弹。
          </p>
        </section>
      </div>

      <TrainingAircraft mode="cas" />
    </main>
  );
}
