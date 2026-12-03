import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import training from "../data/air-training.json";
import policies from "../data/air-ai-policies.json";
import { Route } from "./routes/_workbench.training_.$mode.$mapId";
import { GameButton, GameLinkButton } from "./components/GameButton";
import { TrainingAircraft } from "./TrainingAircraft";
import "./cas-training.css";

export function AirTraining() {
  const { mode, mapId } = Route.useParams();
  if (mode !== training.module || mapId !== training.mapId) {
    return (
      <main className="wt-cas-page">
        <h2>未找到训练地图</h2>
        <Link className="wt-cas-text-link" to="/training/" search={{ mode: "air" }}>
          返回AI训练列表
        </Link>
      </main>
    );
  }
  return <AirTrainingDetail />;
}

function AirTrainingDetail() {
  const [difficulty, setDifficulty] = useState(training.defaultDifficulty);
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const task = training.tasks.find((task) => task.id === difficulty) ?? training.tasks[0];
  const policy = Object.entries(policies.profiles).find(([id]) => id === task.id)?.[1];
  const message = copied?.url === task.url ? (copied.ok ? "已复制" : "请选中任务URL手动复制") : "";
  async function copyURL() {
    const url = task.url;
    try {
      await navigator.clipboard.writeText(url);
      setCopied({ url, ok: true });
    } catch {
      setCopied({ url, ok: false });
      if (input.current?.value === url) {
        input.current.focus();
        input.current.select();
      }
    }
  }
  return (
    <main className="wt-cas-page" aria-labelledby="air-training-title">
      <header className="wt-cas-heading">
        <Link className="wt-cas-back" to="/training/" search={{ mode: "air" }}>
          返回AI训练列表
        </Link>
        <h2 id="air-training-title">{training.map} · 空战训练</h2>
        <p>{training.summary}</p>
      </header>
      <p className="wt-cas-status">试飞候选。{training.runtimeNote}</p>
      <section className="wt-cas-panel" aria-labelledby="air-strength-title">
        <h3 id="air-strength-title">选择训练强度</h3>
        <fieldset className="wt-cas-difficulties">
          <legend className="wt-cas-sr-only">空战训练强度</legend>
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
              <span>{item.label}</span>
            </label>
          ))}
        </fieldset>
        <p className="wt-cas-description">{task.description}</p>
        {policy && (
          <dl className="wt-cas-forces">
            <div>
              <dt>敌机</dt>
              <dd>
                {policy.enemyCount}架{" "}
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
              <dt>原生挂载</dt>
              <dd>
                每架 {training.opponent.missilesPerAircraft}枚 {training.opponent.weapon}
              </dd>
            </div>
            <div>
              <dt>允许交战</dt>
              <dd>计时开始后 {policy.releaseSeconds.join("／")} 秒</dd>
            </div>
            <div>
              <dt>存活练习时长</dt>
              <dd>{policy.survivalSeconds}秒</dd>
            </div>
          </dl>
        )}
        <label className="wt-cas-url-label" htmlFor="air-mission-url">
          {task.label}任务URL
        </label>
        <input
          id="air-mission-url"
          ref={input}
          className="wt-cas-url"
          value={task.url}
          readOnly
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <div className="wt-cas-actions">
          <GameButton tone="primary" onClick={() => void copyURL()}>
            复制任务URL
          </GameButton>
          <GameLinkButton href={training.zipURL} download>
            下载空战任务 ZIP
          </GameLinkButton>
          <output className="wt-cas-copy-result">{message}</output>
        </div>
      </section>
      <div className="wt-cas-instructions">
        <section className="wt-cas-panel" aria-labelledby="air-start-title">
          <h3 id="air-start-title">在游戏内启动</h3>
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
            官方任务加载说明
          </a>
        </section>
        <section className="wt-cas-panel" aria-labelledby="air-rules-title">
          <h3 id="air-rules-title">训练规则</h3>
          <ul>
            {training.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </section>
      </div>
      <TrainingAircraft mode="air" />
      <details className="wt-cas-panel">
        <summary>场景来源</summary>
        <ul>
          {training.evidence.map((source) => (
            <li key={source.url}>
              <a className="wt-cas-text-link" href={source.url} target="_blank" rel="noreferrer">
                {source.label}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </main>
  );
}
