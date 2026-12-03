import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { readTrainingPreferences, saveTrainingPreferences } from "./training-preferences";
import training from "../data/cas-training.json";
import { TrainingPlayerConfigurator } from "./TrainingPlayerConfigurator";
import { Route as DetailRoute } from "./routes/_workbench.training_.$mode.$mapId";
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
  const [difficulty, setDifficulty] = useState(() => readTrainingPreferences().difficulty);
  useEffect(() => { saveTrainingPreferences({difficulty}); }, [difficulty]);
  const task = training.tasks.find((item) => item.id === difficulty) ?? training.tasks[0];
  return (
    <main className="wt-cas-page wt-cas-config-page" aria-labelledby="cas-title">
      <header className="wt-cas-compact-heading">
        <Link className="wt-cas-back" to="/training/" search={{ mode: "cas" }}>
          返回AI训练列表
        </Link>
        <h2 id="cas-title">{training.map} · CAS训练</h2>
        <span className="wt-cas-scene-summary">
          {task.friendlyTotal} vs {task.enemyTotal} · 含防空 · 友军机场
        </span>
        <span className="wt-cas-hint">本地单人 · 待游戏内试飞</span>
      </header>
      <TrainingPlayerConfigurator
        difficulty={task.id}
        difficultyLabel={task.label}
        onDifficultyChange={setDifficulty}
      />
    </main>
  );
}
