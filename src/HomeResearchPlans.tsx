import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useState } from "react";
import { useGaijin } from "./GaijinContext";
import { Link } from "@tanstack/react-router";
import { ResearchPoints } from "./ResearchPoints";
import { compactResearchPoints } from "./research-number-format";
import { Modal } from "./Modal";
import { VehicleTile } from "./VehicleTile";
import {
  homeCanonicalOwned,
  homeResearchPrerequisites,
  homeResearchStatus,
  homeResearchProgress,
  homeResearchRemainingPoints,
  homeVehiclePresentation,
  type homeDashboardSummary,
} from "./home-dashboard-model";
import "./home-watch-section.css";

type Plan = ReturnType<typeof homeDashboardSummary>["plans"][number];
const PAGE_SIZE = 3;
export function HomeResearchPlans({
  plans,
  ownedIds,
}: {
  plans: Plan[];
  ownedIds: ReadonlySet<string> | null;
}) {
 useLocale();
  const [selected, setSelected] = useState<string | null>(null);
  const gaijin = useGaijin();
  const profile = gaijin.status?.status === "connected" ? gaijin.profile : null;
  const [requestedPage, setRequestedPage] = useState(1);
  const pages = Math.max(1, Math.ceil(plans.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const offset = (page - 1) * PAGE_SIZE;
  const owned = ownedIds === null ? null : homeCanonicalOwned(ownedIds);
  const selectedPlan = plans.find((p) => p.key === selected);
  const prerequisites = selectedPlan ? homeResearchPrerequisites(selectedPlan.targetId) : null;
  return (
    <>
      <div className="wt-home-research-list">
        {plans.slice(offset, offset + PAGE_SIZE).map((plan) => {
          const entry = homeVehiclePresentation(plan.targetId);
          const status = homeResearchStatus(plan.targetId, ownedIds);
          const researched = homeCanonicalOwned([
            ...plan.researchedIds,
            ...(ownedIds || []),
            ...(profile?.owned || []),
          ]);
          for (const row of profile?.units || []) {
            const entry = homeVehiclePresentation(row.id);
            const rp = entry?.card?.rp;
            if (
              rp != null &&
              row.progress != null &&
              Number.isSafeInteger(row.progress) &&
              row.progress >= rp
            )
              researched.add(entry!.canonicalId);
          }
          const progressById = new Map(profile ? gaijin.progressById : []);
          const reported = entry ? progressById.get(entry.canonicalId) : undefined;
          if (reported == null && plan.targetProgress > 0)
            progressById.set(entry?.canonicalId || plan.targetId, plan.targetProgress);
          const progress = homeResearchProgress(plan.targetId, researched, progressById);
          const remainingPoints = homeResearchRemainingPoints(
            plan.targetId,
            researched,
            progressById,
          );
          return (
            <article className="wt-home-research-item" key={plan.key}>
              {entry?.card ? (
                <VehicleTile
                  showResearchProgress
                  unit={entry.card}
                  country={entry.country}
                  countryFlag={entry.flag}
                  showRank
                  owned={owned?.has(entry.canonicalId)}
                />
              ) : (
                <strong>{plan.targetName || "名称待核验"}</strong>
              )}
              <div className="wt-home-research-actions">
                {progress ? (
                  <div className="wt-home-research-progress">
                    <div>
                      <span>研发完成度</span>
                      <strong>{progress.percent}%</strong>
                    </div>
                    <div className="wt-home-research-progress-row">
                      <progress
                        max={100}
                        value={progress.percent}
                        aria-label={`${plan.targetName || "研发目标"}研发完成度`}
                      />
                      <span
                        className="wt-home-research-cost"
                        title={
                          remainingPoints === null
                            ? "剩余研发点数待核验"
                            : `目标及前置载具尚需研发：${remainingPoints.toLocaleString("zh-CN")} RP`
                        }
                      >
                        剩余研发点数：
                        {remainingPoints === null ? (
                          t("待核验")
                        ) : (
                          <ResearchPoints>{compactResearchPoints(remainingPoints)}</ResearchPoints>
                        )}
                      </span>
                    </div>
                    <span>
                      已研发 {progress.completed} / {progress.total} 辆车辆（含目标）
                    </span>
                  </div>
                ) : (
                  <span>研发完成度：未知 · 剩余研发点数：待核验</span>
                )}
                {status.state === "researching" && <span>{t("正在研发")}</span>}
                {status.state === "owned" && <span>{t("已拥有")}</span>}
                <div className="wt-home-research-links">
                  <Link
                    to="/tree"
                    search={{
                      country: plan.country,
                      category: plan.category,
                      plan: true,
                      target: plan.targetId,
                    }}
                    preload={false}
                  >{t("查看详情")}</Link>
                  <button
                    type="button"
                    className="wt-home-text-action"
                    onClick={() => setSelected(plan.key)}
                  >{t("前置车辆")}</button>
                  <Link
                    to="/tree"
                    search={{
                      country: plan.country,
                      category: plan.category,
                      plan: true,
                      target: plan.targetId,
                    }}
                    preload={false}
                  >{t("继续研发 →")}</Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {pages > 1 && (
        <nav className="wt-home-watch-pagination" aria-label={t("研发计划分页")}>
          <button
            type="button"
            className="quiet-button"
            aria-label={t("上一页")}
            title={t("上一页")}
            disabled={page <= 1}
            onClick={() => setRequestedPage(page - 1)}
          >
            ‹
          </button>
          <span aria-live="polite">{t("第")}{page} / {pages}{t("页 · 共")}{plans.length} 个计划
          </span>
          <button
            type="button"
            className="quiet-button"
            aria-label={t("下一页")}
            title={t("下一页")}
            disabled={page >= pages}
            onClick={() => setRequestedPage(page + 1)}
          >
            ›
          </button>
        </nav>
      )}
      {selectedPlan && (
        <Modal
          title={`${selectedPlan.targetName || "研发目标"} · 前置车辆`}
          close={() => setSelected(null)}
          className="wt-home-prerequisites-modal"
        >
          <div className="wt-home-prerequisites-content">
            {prerequisites === null ? (
              <p>{t("前置资料待核验。")}</p>
            ) : prerequisites.length === 0 ? (
              <p>{t("这辆载具没有前置车辆。")}</p>
            ) : (
              <>
                <p>
                  {owned
                    ? t("按研发顺序展示，已拥有车辆已标注。")
                    : t("按研发顺序展示；绑定角色并同步车库后可查看拥有状态。")}
                </p>
                <div className="wt-home-prerequisites-grid">
                  {prerequisites.map((id) => {
                    const entry = homeVehiclePresentation(id);
                    return entry?.card ? (
                      <div key={id} className="wt-home-prerequisite">
                        <VehicleTile
                          showResearchProgress
                          unit={entry.card}
                          country={entry.country}
                          countryFlag={entry.flag}
                          showRank
                          owned={owned?.has(id)}
                        />
                        <span>
                          {owned === null ? t("拥有状态未知") : owned.has(id) ? t("已拥有") : t("尚未拥有")}
                        </span>
                      </div>
                    ) : (
                      <p key={id}>{t("载具资料待核验")}</p>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
