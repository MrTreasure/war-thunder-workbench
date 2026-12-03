import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import training from "../data/cas-training.json";
import aiPolicies from "../data/cas-ai-policies.json";
import { GameButton, GameLinkButton } from "./components/GameButton";
import { Route as DetailRoute } from "./routes/_workbench.training_.$mode.$mapId";
import { TrainingAircraft } from "./TrainingAircraft";
import "./cas-training.css";

export function CasTraining() {
  useLocale();
  const { mode, mapId } = DetailRoute.useParams();
  if (mode !== training.module || mapId !== training.mapId) {
    return (
      <main className="wt-cas-page" aria-labelledby="cas-missing-title">
        <header className="wt-cas-heading">
          <h2 id="cas-missing-title">{t("未找到训练地图")}</h2>
        </header>
        <p className="wt-cas-description">
          {t("这个训练模式或地图暂无可用任务，请返回列表选择。")}
        </p>
        <Link
          className="wt-cas-text-link"
          to="/training/"
          search={{ mode: mode === "air" ? "air" : "cas" }}
        >
          {t("返回AI训练列表")}
        </Link>
      </main>
    );
  }
  return <CasTrainingDetail />;
}

function CasTrainingDetail() {
  const [difficulty, setDifficulty] = useState(training.defaultDifficulty);
  const [copyResult, setCopyResult] = useState<{ url: string; copied: boolean } | null>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const task = training.tasks.find((item) => item.id === difficulty) ?? training.tasks[0];
  const currentCopy = copyResult?.url === task.url ? copyResult : null;
  const policy = Object.entries(aiPolicies.profiles).find(([id]) => id === task.id)?.[1];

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
        <Link className="wt-cas-back" to="/training/" search={{ mode: "cas" }}>
          {t("返回AI训练列表")}
        </Link>
        <h2 id="cas-title">{t("{0} · CAS训练", [t(training.map)])}</h2>
        <p>{t(training.summary)}</p>
      </header>

      <p className="wt-cas-status">
        {t("任务候选，尚未在游戏内试飞。已完成文件检查，实际出生、推进、交火与防空表现待试用。")}
      </p>

      <section className="wt-cas-panel" aria-labelledby="cas-mission-title">
        <h3 id="cas-mission-title">{t("选择训练强度")}</h3>
        <fieldset className="wt-cas-difficulties">
          <legend className="wt-cas-sr-only">{t("任务难度")}</legend>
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
              <span>{t(item.label)}</span>
            </label>
          ))}
        </fieldset>
        <p className="wt-cas-description">{t(task.description)}</p>
        <dl className="wt-cas-forces">
          <div>
            <dt>{t("友军地面编组 · 共 {0} 辆", [task.friendlyTotal])}</dt>
            <dd>
              {t(task.friendlyComposition)}
              {task.friendlyReserve > 0 && (
                <span className="wt-cas-force-reserve">
                  {t("其中")}
                  {task.friendlyReserve}
                  {t("辆在后续出击")}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>{t("敌军地面编组 · 共 {0} 辆", [task.enemyTotal])}</dt>
            <dd>
              {t(task.enemyComposition)}
              {task.enemyReserve > 0 && (
                <span className="wt-cas-force-reserve">
                  {t("其中")}
                  {task.enemyReserve}
                  {t("辆在后续出击")}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>{t("友军防空")}</dt>
            <dd>{t(task.friendlyDefense)}</dd>
          </div>
          <div>
            <dt>{t("敌军防空")}</dt>
            <dd>{t(task.enemyDefense)}</dd>
          </div>
          {(task.friendlyReserve > 0 || task.enemyReserve > 0) && (
            <div>
              <dt>{t("后续出击时间")}</dt>
              <dd>
                {t("开局")}
                {task.reserveAfterSeconds}
                {t("秒后")}
              </dd>
            </div>
          )}
        </dl>

        <label className="wt-cas-url-label" htmlFor="cas-mission-url">
          {t("{0}任务完整URL", [t(task.label)])}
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
            {t("复制任务URL")}
          </GameButton>
          <GameLinkButton href={training.zipURL} download>
            {t("下载三难度任务 ZIP")}
          </GameLinkButton>
          <output className="wt-cas-copy-result">
            {currentCopy
              ? currentCopy.copied
                ? t("已复制，可到游戏内粘贴。")
                : t("自动复制未成功，请选中上方完整URL手动复制。")
              : ""}
          </output>
        </div>
        <p className="wt-cas-hint">
          {t(
            "这是使用机库自选飞机的URL房间任务。ZIP内为BLK任务文件；TXT直链与对应BLK内容相同，客户端兼容待试用。",
          )}
        </p>
      </section>

      {policy && (
        <section className="wt-cas-panel" aria-labelledby="cas-tactics-title">
          <h3 id="cas-tactics-title">{t("{0}档 AI策略", [t(task.label)])}</h3>
          <p className="wt-cas-description">{t(training.aiStrategy.overview)}</p>
          <dl className="wt-cas-forces">
            <div>
              <dt>{t("三组计划投入时间")}</dt>
              <dd>{t("开局后 {0} 秒，组内另有错时", [policy.releaseSeconds.join(" / ")])}</dd>
            </div>
            <div>
              <dt>{t("推进路线")}</dt>
              <dd>
                {policy.sideObjectives
                  ? t("部分小组经原生 A／C 区域再向 B 推进")
                  : t("分组直接向 B 推进")}
              </dd>
            </div>
            <div>
              <dt>{t("减员后重整")}</dt>
              <dd>
                {policy.regroupEnabled
                  ? t("本组损失 {0} 辆坦克后，短停 {1} 秒；每组最多一次", [
                      policy.regroupLossThreshold,
                      policy.regroupSeconds,
                    ])
                  : t("此档不启用")}
              </dd>
            </div>
            <div>
              <dt>{t("反夺点")}</dt>
              <dd>
                {t("对方连续独占 B 达")}
                {policy.recaptureHoldSeconds} {t("秒，机动／支援组可一次提前投入或转向 B")}
              </dd>
            </div>
          </dl>
          <ul>
            {training.aiStrategy.features.map((feature) => (
              <li key={t(feature)}>{t(feature)}</li>
            ))}
          </ul>
          <p className="wt-cas-hint">{t(training.aiStrategy.parameterNote)}</p>
          <details>
            <summary>{t("GitHub 设计参考")}</summary>
            <ul>
              {training.aiStrategy.sources.map((source) => (
                <li key={source.url}>
                  <a
                    className="wt-cas-text-link"
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t(source.label)}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <div className="wt-cas-instructions">
        <section className="wt-cas-panel" aria-labelledby="cas-start-title">
          <h3 id="cas-start-title">{t("在游戏内启动")}</h3>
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
            {t("查看官方URL任务账号资格与说明 ↗")}
          </a>
        </section>
        <section className="wt-cas-panel" aria-labelledby="cas-rules-title">
          <h3 id="cas-rules-title">{t("地面战局规则")}</h3>
          <ul>
            {training.rules.map((rule) => (
              <li key={rule}>{t(rule)}</li>
            ))}
          </ul>
          <p className="wt-cas-hint">
            {t("占点使用任务自定义区域判定。载具采用正常属性，不增加推力、无敌或无限补弹。")}
          </p>
        </section>
      </div>

      <TrainingAircraft mode="cas" />
    </main>
  );
}
