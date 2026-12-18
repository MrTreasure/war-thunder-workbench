import {useLocale} from "./i18n/react";
import {t} from "./i18n/core";
import { loadoutName } from "./plan-favorites";
import { lazy, Suspense, useEffect, useState } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useLoadoutPlans } from "./loadout-storage";
import { loadoutRequest } from "./loadout-api";
import { useVehicleCatalog } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import { checkLoadout, loadoutRevision, validLoadoutPlan, type LoadoutPlan } from "./loadouts";
import type { WikiLoadouts } from "./models";
import type { LoadoutShare } from "./loadout-shares";
import { LoadoutPlanCard } from "./LoadoutPlanCard";
import { Modal } from "./Modal";
import "./loadouts.css";
import "./TrainingLoadoutPicker.css";
import { loadoutWeaponName } from "./loadout-presentation";

const Editor = lazy(() =>
  import("./LoadoutWorkbench").then((module) => ({ default: module.LoadoutWorkbench })),
);

/** Full content identities and the actual source snapshot travel together.
 * A valid Wiki plan does not establish a native mission preset/slot mapping. */
export type TrainingLoadoutSelection = {
  source: "saved" | "share" | "editor";
  plan: LoadoutPlan;
  snapshot: WikiLoadouts;
  shareId?: string;
};
export type TrainingLoadoutPickerProps = {
  country: string;
  vehicleId: string;
  value: TrainingLoadoutSelection | null;
  onChange: (selection: TrainingLoadoutSelection) => void;
  disabled?: boolean;
};

export function TrainingLoadoutPicker(props: TrainingLoadoutPickerProps) {
 useLocale();
  const account = useWorkbenchAccount();
  const owner = account.session?.user?.id;
  if (!owner)
    return (
      <section className="wt-training-loadout-picker">
        <p>{t("登录后选择自己的云端方案、玩家分享或模拟配置挂载。")}</p>
        <button
          className="quiet-button"
          disabled={account.busy || account.initializing}
          onClick={() => void account.login()}
        >
          {t("登录并选择挂载")}</button>
      </section>
    );
  return (
    <PickerContent
      key={`${owner}:${account.identityVersion}:${props.country}:${props.vehicleId}`}
      {...props}
      owner={owner}
    />
  );
}

function PickerContent({
  country,
  vehicleId,
  value,
  onChange,
  disabled = false,
  owner,
}: TrainingLoadoutPickerProps & { owner: string }) {
  const [saved, , savedError, savedState] = useLoadoutPlans(owner);
  const facts = useVehicleCatalog([country]);
  const candidate = facts.get(vehicleId);
  const unit = candidate?.country === country ? candidate : undefined;
  const data = unit?.wikiDetails?.loadouts;
  const [catalogError, setCatalogError] = useState("");
  const [chooser, setChooser] = useState(false);
  const [tab, setTab] = useState<"saved" | "share">("saved");
  const [shares, setShares] = useState<LoadoutShare[]>([]);
  const [shareError, setShareError] = useState("");
  const [shareLoading, setShareLoading] = useState(false);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<{ plan: LoadoutPlan | null } | null>(null);
  const selected =
    value?.plan.country === country && value.plan.vehicleId === vehicleId ? value : null;

  useEffect(() => {
    let active = true;
    void vehicleStore.ensure(country).catch((error: unknown) => {
      if (active) setCatalogError(error instanceof Error ? error.message : "挂载资料读取失败。");
    });
    return () => {
      active = false;
    };
  }, [country, reload]);
  useEffect(() => {
    if (!chooser || tab !== "share") return;
    const controller = new AbortController();
    const query = new URLSearchParams({ country, vehicle: vehicleId, offset: String(offset) });
    // Same vehicle-associated public recommendations used by the existing dossier.
    void loadoutRequest<{ items: LoadoutShare[]; hasMore?: boolean }>(
      `recommendations?${query}`,
      undefined,
      controller.signal,
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(response.items)) throw Error("分享方案格式不正确。");
        setShares(
          response.items.filter(
            (item) =>
              validLoadoutPlan(item.plan) &&
              item.plan.country === country &&
              item.plan.vehicleId === vehicleId,
          ),
        );
        setMore(response.hasMore ?? response.items.length === 24);
        setShareError("");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setShareError(error instanceof Error ? error.message : "分享方案读取失败。");
      })
      .finally(() => {
        if (!controller.signal.aborted) setShareLoading(false);
      });
    return () => controller.abort();
  }, [country, vehicleId, tab, offset, reload, chooser]);

  const problem = (plan: LoadoutPlan) => {
    if (!data || data.status !== "available") return "当前机型的挂载资料尚不可用。";
    if (!validLoadoutPlan(plan) || plan.country !== country || plan.vehicleId !== vehicleId)
      return "方案与当前机型不匹配。";
    if (loadoutRevision(data) !== plan.sourceHash) return "方案需按当前挂载资料重新核对。";
    return checkLoadout(data, plan.mounts, plan.preset)
      .issues.map((issue) => issue.message)
      .join("；");
  };
  const choose = (
    plan: LoadoutPlan,
    source: TrainingLoadoutSelection["source"],
    shareId?: string,
  ) => {
    if (!data || problem(plan)) return;
    setChooser(false);
    onChange({
      source,
      plan: structuredClone(plan),
      snapshot: structuredClone(data),
      ...(shareId ? { shareId } : {}),
    });
  };
  const personal = saved.filter((plan) => plan.country === country && plan.vehicleId === vehicleId);

  return (
    <section className="wt-training-loadout-picker" aria-label="训练挂载方案">
      <div className="wt-mount-section-heading">
        <h3>{t("训练挂载")}</h3>
        <button
          className="quiet-button"
          disabled={disabled || data?.status !== "available"}
          onClick={() => setEditor({ plan: selected?.plan ?? null })}
        >
          {t("模拟配置挂载")}</button>
      </div>
      {catalogError && (
        <p role="alert">
          {catalogError}
          <button
            onClick={() => {
              setCatalogError("");
              setReload((n) => n + 1);
            }}
          >
            {t("重试")}</button>
        </p>
      )}
      {!data && !catalogError && <p aria-live="polite">{t("正在读取机型挂载资料…")}</p>}
      {data && data.status !== "available" && <p>{t("该机型暂无完整挂载资料。")}</p>}
      {selected && (
        <section className="wt-training-loadout-selected" aria-label="已选训练挂载">
          <strong>{loadoutName(selected.plan.name)}</strong>
          <p>
            {checkLoadout(selected.snapshot, selected.plan.mounts, selected.plan.preset)
              .weapons.map((weapon) => `${loadoutWeaponName(weapon.name)} × ${weapon.count}`)
              .join("；") || "无外挂"}
          </p>
        </section>
      )}
      <div className="wt-training-loadout-actions">
        <button
          disabled={disabled}
          onClick={() => {
            setTab("saved");
            setChooser(true);
          }}
        >
          {t("我的方案")}</button>
        <button
          disabled={disabled}
          onClick={() => {
            setTab("share");
            setShareLoading(true);
            setChooser(true);
          }}
        >
          {t("玩家分享")}</button>
      </div>
      {chooser && (
        <Modal
          title="选择训练挂载方案"
          close={() => setChooser(false)}
          className="wt-training-loadout-list"
        >
          <nav className="wt-lineup-sections wt-mount-tabs" aria-label="挂载方案来源">
            <button
              className="wt-lineup-section-link"
              aria-pressed={tab === "saved"}
              onClick={() => setTab("saved")}
            >
              {t("我的方案")}</button>
            <button
              className="wt-lineup-section-link"
              aria-pressed={tab === "share"}
              onClick={() => {
                if (tab !== "share") {
                  setShareLoading(true);
                  setShareError("");
                  setTab("share");
                }
              }}
            >
              {t("玩家分享")}</button>
          </nav>
          {tab === "saved" && (
            <>
              {savedState.loading && <p aria-live="polite">{t("正在读取云端方案…")}</p>}
              {savedError && (
                <p role="alert">
                  {savedError}
                  <button onClick={() => void savedState.reload()}>{t("重新读取")}</button>
                </p>
              )}
              {!savedState.loading && !savedError && !personal.length && (
                <p>{t("还没有该机型的云端方案，可用模拟挂载创建。")}</p>
              )}
              {personal.map((plan) => (
                <LoadoutPlanCard
                  key={plan.id}
                  title={loadoutName(plan.name)}
                  preview={savedState.summaries[plan.id]?.preview}
                  meta={`资料 ${plan.sourceDate.slice(0, 10)}`}
                >
                  {problem(plan) && <p className="wt-mount-warning">{problem(plan)}</p>}
                  <button
                    disabled={disabled || !!problem(plan)}
                    onClick={() => choose(plan, "saved")}
                  >
                    {t("用于训练")}</button>
                  <button
                    disabled={disabled || data?.status !== "available"}
                    onClick={() => {
                      setChooser(false);
                      setEditor({ plan });
                    }}
                  >
                    {t("打开并核对")}</button>
                </LoadoutPlanCard>
              ))}
              <button
                className="quiet-button"
                disabled={savedState.loading}
                onClick={() => void savedState.reload()}
              >
                {t("刷新我的方案")}</button>
            </>
          )}
          {tab === "share" && (
            <>
              {shareLoading && <p aria-live="polite">{t("正在读取玩家分享…")}</p>}
              {shareError && (
                <p role="alert">
                  {shareError}
                  <button
                    onClick={() => {
                      setShareLoading(true);
                      setShareError("");
                      setReload((n) => n + 1);
                    }}
                  >
                    {t("重试")}</button>
                </p>
              )}
              {!shareLoading && !shareError && !shares.length && <p>{t("暂无该机型的玩家分享。")}</p>}
              {!shareLoading &&
                !shareError &&
                shares.map((item) => (
                  <LoadoutPlanCard
                    key={item.id}
                    title={item.plan.name}
                    preview={item.preview}
                    tags={item.tags}
                    meta={`资料 ${item.plan.sourceDate.slice(0, 10)}`}
                  >
                    {problem(item.plan) && <p className="wt-mount-warning">{problem(item.plan)}</p>}
                    <button
                      disabled={disabled || !!problem(item.plan)}
                      onClick={() => choose(item.plan, "share", item.id)}
                    >
                      {t("用于训练")}</button>
                    <button
                      disabled={disabled || data?.status !== "available"}
                      onClick={() => {
                        setChooser(false);
                        setEditor({ plan: { ...item.plan, id: crypto.randomUUID() } });
                      }}
                    >
                      {t("模拟编辑此方案")}</button>
                  </LoadoutPlanCard>
                ))}
              <div className="wt-mount-pagination">
                <button
                  disabled={!offset || shareLoading}
                  onClick={() => {
                    setShareLoading(true);
                    setOffset((n) => Math.max(0, n - 24));
                  }}
                >
                  {t("上一页")}</button>
                <button
                  disabled={!more || shareLoading}
                  onClick={() => {
                    setShareLoading(true);
                    setOffset((n) => n + 24);
                  }}
                >
                  {t("下一页")}</button>
              </div>
            </>
          )}
        </Modal>
      )}
      {editor && (
        <Modal
          title="模拟配置训练挂载"
          close={() => {
            setEditor(null);
            void savedState.reload();
          }}
          className="wt-training-loadout-editor"
        >
          <Suspense fallback={<p aria-live="polite">{t("正在打开模拟挂载…")}</p>}>
            <Editor
              embedded={{
                country,
                vehicleId,
                initialPlan: editor.plan,
                onUse: (plan, snapshot) => {
                  onChange({ source: "editor", plan, snapshot });
                  setEditor(null);
                  void savedState.reload();
                },
              }}
            />
          </Suspense>
        </Modal>
      )}
    </section>
  );
}
