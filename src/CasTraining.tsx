import { useRef, useState } from "react";
import training from "../data/cas-training.json";
import { GameButton, GameLinkButton } from "./components/GameButton";
import "./cas-training.css";

export function CasTraining() {
  const [difficulty, setDifficulty] = useState(training.defaultDifficulty);
  const [country, setCountry] = useState("");
  const [copyResult, setCopyResult] = useState<{ url: string; copied: boolean } | null>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const task = training.tasks.find((item) => item.id === difficulty) ?? training.tasks[0];
  const aircraft = training.aircraft.filter((item) => !country || item.country === country);
  const currentCopy = copyResult?.url === task.url ? copyResult : null;

  async function copyURL() {
    const url = task.url;
    try {
      await navigator.clipboard.writeText(url);
      setCopyResult({ url, copied: true });
    } catch {
      setCopyResult({ url, copied: false });
      if (urlInput.current?.value === url) {
        urlInput.current.focus();
        urlInput.current.select();
      }
    }
  }

  return (
    <main className="wt-cas-page" aria-labelledby="cas-title">
      <header className="wt-cas-heading">
        <h2 id="cas-title">CAS 训练</h2>
        <p>{training.map}地图 · 单人自定义房间 · 投弹／空地导弹／地面防空</p>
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
            <dt>友军坦克</dt>
            <dd>
              {task.friendlyInitial}辆主力＋{task.friendlyReserve}辆增援
            </dd>
          </div>
          <div>
            <dt>敌军坦克</dt>
            <dd>
              {task.enemyInitial}辆主力＋{task.enemyReserve}辆增援
            </dd>
          </div>
          <div>
            <dt>敌方防空</dt>
            <dd>{task.defense}</dd>
          </div>
          <div>
            <dt>增援时间</dt>
            <dd>开局{task.reserveAfterSeconds}秒后，双方各一批</dd>
          </div>
        </dl>

        <label className="wt-cas-url-label" htmlFor="cas-mission-url">
          {task.label}任务完整URL
        </label>
        <input
          id="cas-mission-url"
          ref={urlInput}
          className="wt-cas-url"
          type="text"
          readOnly
          value={task.url}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <div className="wt-cas-actions">
          <GameButton tone="primary" onClick={() => void copyURL()}>
            复制任务URL
          </GameButton>
          <GameLinkButton href={training.zipURL} download>
            下载三难度任务 ZIP
          </GameLinkButton>
          <output className="wt-cas-copy-result">
            {currentCopy
              ? currentCopy.copied
                ? "已复制，可到游戏内粘贴。"
                : "自动复制未成功，请选中上方完整URL手动复制。"
              : ""}
          </output>
        </div>
        <p className="wt-cas-hint">
          这是使用机库自选飞机的URL房间任务。ZIP内为BLK任务文件；TXT直链与对应BLK内容相同，客户端兼容待试用。
        </p>
      </section>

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

      <section className="wt-cas-panel" aria-labelledby="cas-aircraft-title">
        <div className="wt-cas-aircraft-heading">
          <div>
            <h3 id="cas-aircraft-title">机库自选与机型参考</h3>
            <p>推荐不是出击白名单。机库拥有、房间允许且挂载合法即可使用。</p>
          </div>
          <label className="wt-cas-country">
            国家
            <select value={country} onChange={(event) => setCountry(event.target.value)}>
              <option value="">全部国家</option>
              {training.countries.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="wt-cas-hint">
          BR参考陆战历史，部分机型随挂载升档；自定义房间不自动按BR匹配，以机库当前配置为准。武器分别练习，单项兼容不代表可以全部混挂。
        </p>
        <output className="wt-cas-aircraft-count">
          显示{aircraft.length}架／共{training.aircraft.length}架
        </output>
        <ul className="wt-cas-aircraft-list">
          {aircraft.map((item) => (
            <li key={item.unitClass} className="wt-cas-aircraft">
              <div className="wt-cas-aircraft-name">
                <a href={item.wikiURL} target="_blank" rel="noreferrer">
                  {item.label} ↗
                </a>
                <span>
                  {item.country} · {item.acquisition}
                </span>
                <small>{item.group}</small>
              </div>
              <div className="wt-cas-aircraft-br">
                <span>陆战历史 BR</span>
                <strong>{typeof item.br === "number" ? item.br.toFixed(1) : item.br}</strong>
              </div>
              <div className="wt-cas-aircraft-weapons">
                <p>{item.weapons}</p>
                <p className="wt-cas-hint">{item.note}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
