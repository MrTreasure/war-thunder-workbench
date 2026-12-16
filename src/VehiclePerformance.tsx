import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
/* oxlint-disable jsx-a11y/no-noninteractive-tabindex -- Horizontal tables remain keyboard-scrollable. */
import type { Vehicle, VehiclePerformanceStage, WikiPerformanceMetric } from "./models";
import { GameTabs } from "./components/GameTabs";
import { ComparisonBars } from "./components/ComparisonBars";
import display from "../data/vehicle-performance-display.json";
import { GameIcon } from "./components/GameIcon";
const stages: { value: VehiclePerformanceStage; label: string }[] = [
  { value: "stock", label: t("初始") },
  { value: "spaded", label: t("完全体") },
  { value: "expert", label: t("专家成员组") },
  { value: "ace", label: t("精英成员组") },
];
const tableStages = stages.filter((stage) => stage.value !== "expert");
const number = (value: number) => value.toLocaleString("zh-CN", { maximumFractionDigits: 3 });
function MetricChart({ metric, mode }: { metric: WikiPerformanceMetric; mode: "ab" | "rb" }) {
 useLocale();
  const values = metric.modes[mode]!;
  const labels: Record<string, string> = display.labels;
  const known = Object.values(values).filter((value): value is number => value !== null);
  const best =
    known.length && metric.direction
      ? metric.direction === "higher"
        ? Math.max(...known)
        : Math.min(...known)
      : null;
  const delta = best !== null && values.stock !== null ? best - values.stock : null;
  const percent = delta !== null && values.stock ? (delta / Math.abs(values.stock)) * 100 : null;
  const unchanged = known.length === stages.length && new Set(known).size === 1;
  const bestStage = stages.find((stage) => values[stage.value] === best);
  return (
    <figure className="wt-performance-chart">
      <figcaption>
        <div>
          <h4>{labels[metric.id] || metric.label}</h4>
          <span>
            {metric.unit}
            {metric.direction === "lower"
              ? " · 越低越好"
              : metric.direction === "higher"
                ? " · 越高越好"
                : ""}
          </span>
        </div>
        {delta !== null && delta !== 0 ? (
          <span
            className="wt-chart-change"
            title={`相对初始 ${delta > 0 ? "+" : ""}${number(delta)} ${metric.unit}`}
          >
            {percent !== null
              ? `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`
              : `${delta > 0 ? "+" : ""}${number(delta)}`}
            <small>
              {bestStage?.value === "ace"
                ? t("精英")
                : bestStage?.value === "expert"
                  ? t("专家")
                  : bestStage?.label}{t("较初始")}</small>
          </span>
        ) : unchanged ? (
          <span className="wt-chart-same">{t("无变化")}</span>
        ) : null}
      </figcaption>
      <ComparisonBars
        series={stages.map((stage) => ({
          id: stage.value,
          label: stage.value === "expert" ? t("专家") : stage.value === "ace" ? t("精英") : stage.label,
          value: values[stage.value],
          basis: metric.sourceBasis[stage.value],
        }))}
        formatValue={number}
      />
      {metric.altitudeM !== null && (
        <p className="wt-chart-context">{t("测定海拔")}{number(metric.altitudeM)} m</p>
      )}
    </figure>
  );
}
export function VehiclePerformance({
  unit,
  category,
  view = "chart",
  comparisonMode,
  onModeChange,
}: {
  unit: Vehicle;
  category: string;
  view?: "chart" | "table";
  comparisonMode: "ab" | "rb";
  onModeChange: (mode: "ab" | "rb") => void;
}) {
 useLocale();
  const data = unit.wikiDetails?.performance;
  const metrics = (data?.metrics || []).filter((metric) => metric.modes[comparisonMode]);
  const priorities: Record<string, string[]> = display.priorities;
  const summary = (priorities[category] || priorities.ground)
    .flatMap((id) => {
      const metric = metrics.find((item) => item.id === id);
      return metric ? [metric] : [];
    })
    .slice(0, display.summaryLimit);
  const id = `performance-${unit.id}-${view}`;
  if (!metrics.length && unit.datamineParameters?.values.length) {
    const parameters = unit.datamineParameters;
    return (
      <section className="wt-performance" aria-label="客户端配置参数">
        <div className="wt-performance-header">
          <h3>{t("客户端配置参数")}</h3>
        </div>
        <p className="calc-note">
          {t("配置原值，不代表街机／历史模式的初始、完全体或成员组加成后性能。未验证的极速、爬升与盘旋数据保持未知。")}
        </p>
        <div className="wt-performance-scroll" tabIndex={0}>
          <table className="wt-performance-table">
            <thead>
              <tr>
                <th scope="col">{t("参数")}</th>
                <th scope="col">{t("数值")}</th>
                <th scope="col">{t("来源")}</th>
              </tr>
            </thead>
            <tbody>
              {parameters.values.map((parameter) => (
                <tr key={`${parameter.sourceIndex}:${parameter.pointer}`}>
                  <th scope="row">{parameter.label}</th>
                  <td>
                    {typeof parameter.value === "boolean"
                      ? parameter.value
                        ? t("有")
                        : t("无")
                      : number(parameter.value)}{" "}
                    {parameter.unit}
                  </td>
                  <td>
                    <a
                      href={parameters.sources[parameter.sourceIndex].url}
                      target="_blank"
                      rel="noreferrer"
                      title={parameter.pointer}
                    >
                      客户端配置
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="calc-note">
          {t("解包版本")} {parameters.version} · {t("核对")} {parameters.checkedAt.slice(0, 10)}
        </p>
      </section>
    );
  }
  return (
    <section
      className="wt-performance"
      aria-label={view === "table" ? t("载具性能数值") : t("载具性能对比")}
    >
      <div className="wt-performance-header">
        <div>
          <GameIcon name="performance" />
          <h3>{view === "table" ? t("性能数值") : t("性能对比")}</h3>
        </div>
        <GameTabs
          id={id}
          label={t("性能对比模式")}
          value={comparisonMode}
          onValueChange={onModeChange}
          items={[
            { value: "ab", label: t("街机 AB") },
            { value: "rb", label: t("历史 RB") },
          ]}
        />
      </div>
      {!!data?.implementedUpdates?.length && (
        <div className="wt-performance-update">
          {data.implementedUpdates.map((update) => (
            <p key={update.text}>
              <a href={update.source} target="_blank" rel="noreferrer">
                {update.version} 更新
              </a>{" "}
              · {update.text}
            </p>
          ))}
        </div>
      )}
      <div
        role="tabpanel"
        id={`${id}-${comparisonMode}-panel`}
        aria-labelledby={`${id}-${comparisonMode}-tab`}
      >
        {data?.status === "available" && metrics.length ? (
          view === "chart" ? (
            <div className="wt-performance-charts" aria-label={t("关键性能图表")}>
              {summary.map((metric) => (
                <MetricChart key={metric.id} metric={metric} mode={comparisonMode} />
              ))}
            </div>
          ) : (
            <section className="wt-performance-scroll" aria-label="三种状态性能数值" tabIndex={0}>
              <table className="wt-performance-table">
                <thead>
                  <tr>
                    <th scope="col">{t("性能项目")}</th>
                    {tableStages.map((stage) => (
                      <th scope="col" key={stage.value}>
                        <span>{stage.label}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((metric) => {
                    const values = metric.modes[comparisonMode]!;
                    return (
                      <tr key={metric.id}>
                        <th scope="row">
                          <span>{metric.label}</span>
                          {metric.weaponName && <small>{metric.weaponName}</small>}
                          <small>
                            {metric.unit}
                            {metric.altitudeM !== null
                              ? ` · 海拔 ${number(metric.altitudeM)} m`
                              : ""}
                            {metric.crewDependent ? " · 受乘员影响" : ""}
                          </small>
                        </th>
                        {tableStages.map((stage) => {
                          const value = values[stage.value];
                          return (
                            <td
                              key={stage.value}

                              title={
                                metric.sourceBasis[stage.value] || t("Wiki 未提供该乘员状态的可靠数值")
                              }
                            >
                              {value === null || value === undefined ? (
                                <span className="wt-performance-unknown">{t("待核对")}</span>
                              ) : (
                                <>
                                  <strong>{number(value)}</strong>
                                </>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )
        ) : (
          <p className="wt-dossier-empty">
            {data?.status === "parse_failed"
              ? t("这辆载具的性能资料需要重新核对，暂不展示未验证数值。")
              : data?.status === "not_provided"
                ? t("Wiki 暂未提供可对比的性能数据。")
                : t("这辆载具的性能对照资料尚未采集。")}
          </p>
        )}
      </div>
      {!!data?.implementedUpdates?.length && (
        <div className="wt-performance-update">
          {data.implementedUpdates.map((update) => (
            <p key={update.text}>
              <a href={update.source} target="_blank" rel="noreferrer">
                {update.version} 更新
              </a>{" "}
              · {update.text}
            </p>
          ))}
        </div>
      )}
      <div
        role="tabpanel"
        hidden
        id={`${id}-${comparisonMode === "ab" ? "rb" : "ab"}-panel`}
        aria-labelledby={`${id}-${comparisonMode === "ab" ? "rb" : "ab"}-tab`}
      />
    </section>
  );
}
