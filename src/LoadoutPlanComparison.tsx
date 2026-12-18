import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { loadoutName } from "./plan-favorites";
/* oxlint-disable jsx-a11y/no-noninteractive-tabindex -- Named table viewport allows keyboard scrolling. */
import { useEffect, useMemo, useState } from "react";
import { Modal } from "./Modal";
import { GameSelect } from "./components/GameSelect";
import type { LoadoutPlan } from "./loadouts";
import { loadoutConfigurationKey } from "./loadout-library";
import type { VehicleFacts } from "./vehicle-store";
import { vehicleStore } from "./vehicle-store";
import { rating } from "./vehicle-labels";
import { loadoutWeaponName } from "./loadout-presentation";
import { compareLoadoutPlans, planComparisonProblem } from "./loadout-plan-comparison";
import "./comparison-purpose.css";
const selectionKey = (plan: LoadoutPlan) => `${plan.id}:${loadoutConfigurationKey(plan)}`;
const number = (value: number | null) =>
  value === null ? t("未知") : value.toLocaleString("zh-CN", { maximumFractionDigits: 3 });
export function LoadoutPlanComparison({
  plans,
  close,
}: {
  plans: LoadoutPlan[];
  close: () => void;
}) {
  useLocale();
  const [ids, setIds] = useState<string[]>([]);
  const [purpose, setPurpose] = useState("payload");
  const [state, setState] = useState<{
    key: string;
    unit?: VehicleFacts;
    error?: string;
  }>({
    key: "",
  });
  const selected = useMemo(
    () => plans.filter((plan) => ids.includes(selectionKey(plan))),
    [plans, ids],
  );
  const selectionProblem = planComparisonProblem(selected);
  const first = selected[0];
  const requestKey =
    !selectionProblem && first ? `${first.country}:${first.vehicleId}:${first.sourceHash}` : "";
  useEffect(() => {
    if (!requestKey || !first) return;
    let active = true;
    void vehicleStore.ensure(first.country).then(
      () => {
        if (active)
          setState({ key: requestKey, unit: vehicleStore.getFacts().get(first.vehicleId) });
      },
      (error: unknown) => {
        if (active)
          setState({
            key: requestKey,
            error: error instanceof Error ? error.message : t("资料读取失败。"),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [requestKey, first]);
  const current = state.key === requestKey ? state : undefined;
  const data = current?.unit?.wikiDetails?.loadouts;
  const comparison = useMemo(
    () => (data ? compareLoadoutPlans(selected, data, rating(current?.unit || {}, "rb")) : null),
    [data, selected, current?.unit],
  );
  const entries = comparison?.entries || [];
  const problem =
    selectionProblem ||
    current?.error ||
    comparison?.problem ||
    (!current ? t("正在读取所选机型资料…") : !data ? t("缺少可还原的挂载资料。") : "");
  const bombing =
    current?.unit?.category === "aviation" &&
    entries.some((entry) => entry.payload.items.length || entry.payload.unknown.length);
  const weaponRows = [
    ...new Map(
      entries.flatMap((entry) => entry.weapons).map((weapon) => [weapon.key, weapon]),
    ).values(),
  ];
  const row = (label: string, values: string[]) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      {values.map((value, index) => (
        <td key={selectionKey(entries[index].plan)}>{value}</td>
      ))}
    </tr>
  );
  return (
    <Modal
      title={t("挂载方案对比")}
      subtitle={t("选择 2–4 套同机型、同资料版本方案；只读比较。")}
      close={close}
      className="wt-mount-compare"
    >
      <div className="wt-plan-compare-selection">
        {plans.map((plan) => (
          <label key={selectionKey(plan)}>
            <input
              type="checkbox"
              checked={ids.includes(selectionKey(plan))}
              disabled={!ids.includes(selectionKey(plan)) && ids.length >= 4}
              onChange={(event) =>
                setIds((old) =>
                  event.target.checked
                    ? [...old, selectionKey(plan)]
                    : old.filter((id) => id !== selectionKey(plan)),
                )
              }
            />
            <span>
              {loadoutName(plan.name)} · {plan.sourceDate.slice(0, 10)}
            </span>
          </label>
        ))}
      </div>
      {problem ? (
        <output className="wt-mount-note">{problem}</output>
      ) : (
        <>
          <section className="wt-purpose-panel">
            <strong>
              {current?.unit?.name} · {entries.length}
              {t("套方案")}
            </strong>
            <label>
              {t("比较用途")}
              <GameSelect value={bombing ? purpose : "payload"} onValueChange={setPurpose}>
                <option value="payload">{t("武器配置与挂重")}</option>
                {bombing && <option value="bombing">{t("空历炸区")}</option>}
              </GameSelect>
            </label>
            <p>
              {t(
                "按数量、武器类型与已知整组挂载重量判断取舍。重量不等于阻力；未公开限制与个人解锁状态未知，不生成最佳挂载。",
              )}
            </p>
            <div className="wt-purpose-summaries">
              {entries.map((entry, index) => (
                <article key={selectionKey(entry.plan)}>
                  <strong>{loadoutName(entry.plan.name)}</strong>
                  <p>
                    {entry.check.issues.length
                      ? t("存在 {0} 项已知规则问题，暂不用于炸区估算。", [
                          entry.check.issues.length,
                        ])
                      : t("整组挂重 {0} 千克；{1} 种来源挂载项。", [
                          number(entry.check.weightKg),
                          entry.weapons.length,
                        ])}
                    {entry.check.weightKg === null || entries[0].check.weightKg === null
                      ? t("重量资料不足，不能比较轻重。")
                      : index > 0
                        ? t("相对首列挂重{0}；更轻不代表实战表现更好。", [
                            entry.check.weightKg === entries[0].check.weightKg
                              ? t("相同")
                              : t("{0} {1} 千克", [
                                  entry.check.weightKg > entries[0].check.weightKg
                                    ? t("增加")
                                    : t("减少"),
                                  number(
                                    Math.abs(entry.check.weightKg - entries[0].check.weightKg),
                                  ),
                                ]),
                          ])
                        : t("首列为挂重参照；更轻不代表实战表现更好。")}
                  </p>
                </article>
              ))}
            </div>
          </section>
          <div className="wt-mount-compare-scroll" tabIndex={0} aria-label={t("挂载方案对比表")}>
            <table className="wt-plan-compare-table">
              <thead>
                <tr>
                  <th scope="col">{t("指标")}</th>
                  {entries.map((entry) => (
                    <th scope="col" key={selectionKey(entry.plan)}>
                      {loadoutName(entry.plan.name)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {row(
                  t("当前挂载 BR · 历史"),
                  entries.map((entry) => entry.effectiveRating || t("待核对")),
                )}
                {row(
                  t("整组挂载重量（千克）"),
                  entries.map((entry) => number(entry.check.weightKg)),
                )}
                {row(
                  t("左翼／右翼挂重（千克）"),
                  entries.map(
                    (entry) => `${number(entry.check.leftKg)} / ${number(entry.check.rightKg)}`,
                  ),
                )}
                {row(
                  t("已知规则"),
                  entries.map((entry) =>
                    entry.check.issues.length
                      ? entry.check.issues.map((issue) => issue.message).join("；")
                      : t("已知规则通过，未公开限制未知"),
                  ),
                )}
                {purpose === "bombing" && bombing && (
                  <>
                    {row(
                      t("已知炸弹 TNT 当量（千克）"),
                      entries.map((entry) =>
                        entry.check.issues.length
                          ? t("配置有冲突")
                          : `${entry.payload.items.length ? number(entry.payload.grams / 1000) : t("未知")}${entry.payload.unknown.length ? t("（仅已知部分）") : ""}`,
                      ),
                    )}
                    {entries[0].tiers.map((tier, index) =>
                      row(
                        t("房间最高 BR {0} · 战区数", [
                          tier.brMax === null ? `${tier.brMin}+` : `${tier.brMin}–${tier.brMax}`,
                        ]),
                        entries.map((entry) => {
                          const result = entry.tiers[index];
                          return entry.check.issues.length
                            ? t("配置有冲突")
                            : result.count === null
                              ? t("资料不足／未选择可计算炸弹")
                              : t("{0}（直接摧毁 {1}）{2}{3}", [
                                  result.count,
                                  result.directAllocation.count,
                                  result.status === "partial" ? t("· 仅已知炸弹") : "",
                                  !result.allocation.optimal ? t("· 已找到的分配") : "",
                                ]);
                        }),
                      ),
                    )}
                  </>
                )}
                {weaponRows.map((weapon) =>
                  row(
                    `${loadoutWeaponName(weapon.name)} · ${weapon.types.join("／") || t("类型未知")}`,
                    entries.map((entry) => {
                      const value = entry.weapons.find((item) => item.key === weapon.key);
                      return value
                        ? t("{0} 件（按来源组合数量）", [number(value.count)])
                        : entry.check.issues.length
                          ? t("未知")
                          : t("未装配");
                    }),
                  ),
                )}
                {row(
                  t("资料日期"),
                  entries.map((entry) => entry.plan.sourceDate.slice(0, 10)),
                )}
                {row(
                  t("校验边界"),
                  entries.map((entry) => entry.check.limitations.join("；")),
                )}
              </tbody>
            </table>
          </div>
          {purpose === "bombing" && bombing && (
            <p className="wt-mount-note">
              {t(
                "仅空历四战区可刷新模板，普通高爆炸弹全部有效命中；含燃烧后自毁，括号为直接清空 HP。逐枚分配，溢出不转移；未知炸弹不补零，特殊地图不套用。各 BR 档并列，不能把不同档的数量直接比较。",
              )}
            </p>
          )}
          {data && (
            <p className="wt-mount-note">
              <a href={data.source} target="_blank" rel="noopener noreferrer">
                {t("官方 Wiki 挂载来源 ↗")}
              </a>{" "}
              {t("· 当前可还原资料日期")}
              {data.checkedAt.slice(0, 10)}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
