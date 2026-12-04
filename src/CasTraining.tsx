import { useLocale } from "./i18n/react";
import { t as trainingText } from "./i18n/core";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { readTrainingPreferences, saveTrainingPreferences } from "./training-preferences";
import training from "../data/cas-training.json";
import { TrainingTaskLink } from "./components/TrainingMissionLinks";
import { TrainingDeploymentMap } from "./TrainingDeploymentMap";
import { Route as DetailRoute } from "./routes/_workbench.training_.$mode.$mapId";
import "./cas-training.css";
import "./cas-room.css";

export function CasTraining() {
  useLocale();
  const { mode, mapId } = DetailRoute.useParams();
  if (mode !== training.module || mapId !== training.mapId) {
    return (
      <main className="wt-cas-page" aria-labelledby="cas-missing-title">
        <header className="wt-cas-heading">
          <h2 id="cas-missing-title">{trainingText("未找到训练地图")}</h2>
        </header>
        <p className="wt-cas-description">{trainingText("这个训练模式或地图暂无可用任务，请返回列表选择。")}</p>
        <Link
          className="wt-cas-text-link"
          to="/training/"
          search={{ mode: mode === "air" ? "air" : "cas" }}
        >{trainingText("返回AI训练列表")}</Link>
      </main>
    );
  }
  return <CasTrainingDetail />;
}

function CasTrainingDetail() {
  const [difficulty, setDifficulty] = useState(() => readTrainingPreferences().difficulty);
  useEffect(() => {
    saveTrainingPreferences({ difficulty });
  }, [difficulty]);
  const task = training.tasks.find((item) => item.id === difficulty) ?? training.tasks[0];
  return (
    <main className="wt-cas-page wt-cas-room-page" aria-labelledby="cas-title">
      <header className="wt-cas-compact-heading">
        <Link className="wt-cas-back" to="/training/" search={{ mode: "cas" }}>{trainingText("返回AI训练列表")}</Link>
        <h2 id="cas-title">{trainingText("战雷工作台 · CAS军演 · {0}", [trainingText(training.map)])}</h2>
        <span className="wt-cas-scene-summary">
          {trainingText("{0} vs {1} · {2} · 友军机场", [task.friendlyTotal, task.enemyTotal, task.airDefenseEnabled ? trainingText("含防空") : trainingText("无AI防空")])}</span>
      </header>
      <p className="wt-cas-room-intro">{trainingText("创建自定义战斗房间，独自训练或邀请其他玩家加入。在游戏内选择队伍、机库载具、挂载与出生点。")}</p>
      <div className="wt-cas-room-workspace">
        <div className="wt-cas-room-setup">
          <section className="wt-cas-panel" aria-labelledby="cas-strength-title">
            <h3 id="cas-strength-title">{trainingText("军演强度")}</h3>
            <fieldset className="wt-cas-difficulties">
              <legend className="wt-cas-sr-only">{trainingText("选择军演强度")}</legend>
              {training.tasks.map((item) => (
                <label
                  key={item.id}
                  className={`wt-cas-difficulty${task.id === item.id ? " is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="cas-difficulty"
                    value={item.id}
                    checked={task.id === item.id}
                    onChange={() => setDifficulty(item.id)}
                  />
                  {trainingText(item.label)}
                </label>
              ))}
            </fieldset>
            <p className="wt-cas-description">{trainingText(task.description)}</p>
            <dl className="wt-cas-forces">
              <div>
                <dt>{trainingText("A队地面AI")}</dt>
                <dd>{trainingText(task.friendlyComposition)}</dd>
              </div>
              <div>
                <dt>{trainingText("B队地面AI")}</dt>
                <dd>{trainingText(task.enemyComposition)}</dd>
              </div>
            </dl>
            <TrainingTaskLink missionURL={task.url} label={trainingText("{0}军演", [trainingText(task.label)])} />
          </section>
          <section className="wt-cas-panel" aria-labelledby="cas-room-guide-title">
            <h3 id="cas-room-guide-title">{trainingText("创建军演房间")}</h3>
            <ol>
              <li>{trainingText("复制任务URL，在游戏内打开「自定义战斗 → 创建房间 → 通过URL加载任务」，粘贴链接并添加任务。")}</li>
              <li>{trainingText("房主设置难度、允许的国家与载具，以及公开或密码房间。可以独自开始，也可以让其他玩家加入。")}</li>
              <li>{trainingText("进入房间后选择队伍、载具、挂载与出生点，再准备出击。挂载使用游戏内原生选装界面。")}</li>
            </ol>
            <p className="wt-cas-hint">{trainingText("允许空队伍，关闭房间自动添加机器人；任务自带地面AI。更换军演强度时，重新添加对应任务URL。")}</p>
          </section>
          <details className="wt-cas-panel wt-cas-room-rules">
            <summary>{trainingText("军演规则")}</summary>
            <ul>
              {training.rules.map((rule) => (
                <li key={trainingText(rule)}>{trainingText(rule)}</li>
              ))}
            </ul>
          </details>
        </div>
        <div className="wt-cas-room-map">
          <TrainingDeploymentMap difficulty={task.id} />
        </div>
      </div>
    </main>
  );
}
