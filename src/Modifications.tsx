import { t, getLocale, localize, vehicleName } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useGaijin } from "./GaijinContext";
import { useAccountWorkspace } from "./workspace-context";
import { modificationState } from "./vehicle-state";
import { VehicleTile } from "./VehicleTile";
import { ModificationGrid } from "./ModificationGrid";
import { GameSelect } from "./components/GameSelect";
import { useState } from "react";
import type { CartItem, Catalog, Modifications, Tree, Vehicle } from "./models";
import { Modal, Metrics } from "./Modal";
import { indexTree } from "./planner";
import { integer, object, strings, useStored } from "./storage";
import { format, makeItem, parseRate, quoteCents, researchPrice } from "./quotes";
interface PartState {
  included: boolean;
  price: string;
  progress: string;
  total: string;
  completed: string[];
}
const valid = (v: unknown): v is PartState =>
  object(v) &&
  typeof v.included === "boolean" &&
  typeof v.price === "string" &&
  typeof v.progress === "string" &&
  typeof v.total === "string" &&
  strings(v.completed);
export function ModificationCalculator({
  catalog,
  modifications,
  tree,
  country,
  category,
  selected,
  close,
  add,
}: {
  catalog: Catalog;
  modifications: Modifications;
  tree: Tree;
  country: string;
  category: string;
  selected: string | null;
  close: () => void;
  add: (item: CartItem) => string;
}) {
  useLocale();
  const index = indexTree(tree);
  const initial = index.aliases.get(selected || "") || selected;
  const [target, setTarget] = useState(
    initial && index.units.has(initial) ? initial : [...index.units.keys()][0],
  );
  const unit = index.units.get(target)!;
  return (
    <Modal
      className="wt-modifications-dialog"
      title={t("配件研发速算")}
      subtitle={t("{0} / {1} · 单独计算此载具的配件", [
        localize(catalog.countries[country]),
        localize(catalog.categories[category]),
      ])}
      close={close}
    >
      <PartsForm
        key={target}
        {...{ catalog, modifications, tree, country, category, unit, add }}
        selector={
          <label className="calc-field">
            {t("目标载具")}
            <GameSelect
              renderOption={(option) => {
                const id = option;
                const unit = index.units.get(id);
                return unit ? <VehicleTile unit={unit} catalog={catalog} /> : null;
              }}
              value={target}
              onValueChange={(value) => setTarget(value)}
            >
              {localize(
                tree.ranks.map((rank) => (
                  <optgroup key={rank.rank} label={`Rank ${rank.rank}`}>
                    {localize(
                      [...index.units.values()]
                        .filter((u) => u.rank === rank.rank)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {vehicleName(u)}
                            {localize(u.side === "special" ? t(" · 独立获取") : "")}
                          </option>
                        )),
                    )}
                  </optgroup>
                )),
              )}
            </GameSelect>
          </label>
        }
      />
    </Modal>
  );
}
function PartsForm({
  catalog,
  modifications,
  country,
  category,
  unit,
  selector,
  add,
}: {
  catalog: Catalog;
  modifications: Modifications;
  tree: Tree;
  country: string;
  category: string;
  unit: Vehicle;
  selector: import("react").ReactNode;
  add: (item: CartItem) => string;
}) {
  const data = modifications[unit.id];
  const [stored, save, error] = useStored<PartState>(
    `wt-mod-v1:${category}:${country}:${unit.id}`,
    {
      included: data?.allUnlockedByDefault ?? unit.premium,
      price: "",
      progress: "0",
      total: "",
      completed: [],
    },
    valid,
  );
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const workspace = useAccountWorkspace();
  const { profile } = useGaijin();
  const elite = workspace?.ownedVehicleIds.has(unit.id) && workspace.eliteIds.has(unit.id);
  const personal = !!(
    elite ||
    profile?.hangar?.parts[unit.id] ||
    data?.items.some(
      (item) => profile?.modificationProgress?.[(unit.id + "_" + item.id).toLowerCase()] != null,
    )
  );
  const [manual, setManual] = useState(false);
  const usePersonal = personal && !manual;
  const actual = () => {
    const unlocked = new Set(profile?.hangar?.parts[unit.id]);
    const completed: string[] = [];
    let spentTotal = 0;
    for (const item of data?.items ?? []) {
      const spent = profile?.modificationProgress?.[(unit.id + "_" + item.id).toLowerCase()];
      const status = modificationState(
        false,
        true,
        item.rp,
        spent,
        unlocked.has(item.id.toLowerCase()),
      );
      if (status === "complete" && data?.itemCostsComplete) completed.push(item.id);
      else if (status === "researching") spentTotal += spent ?? 0;
    }
    return {
      included: !!(elite || data?.allUnlockedByDefault || unit.premium),
      progress: String(spentTotal),
      completed,
      total: "",
    };
  };
  const state = {
    ...stored,
    ...(usePersonal ? actual() : {}),
    price: priceDraft ?? researchPrice(category, stored.price),
  };
  const [message, setMessage] = useState("");
  const base = state.included
    ? 0
    : state.total === ""
      ? (data?.totalRp ?? null)
      : /^\d+$/.test(state.total) &&
          integer(Number(state.total)) &&
          Number(state.total) <= 10_000_000
        ? Number(state.total)
        : null;
  const progress =
    /^\d+$/.test(state.progress) && integer(Number(state.progress)) ? Number(state.progress) : null;
  const completed =
    !state.included && data?.itemCostsComplete
      ? data.items
          .filter((item) => state.completed.includes(item.id))
          .reduce((sum, item) => sum + (item.rp || 0), 0)
      : 0;
  const rp =
    usePersonal && !state.included && !data?.itemCostsComplete
      ? null
      : base !== null && progress !== null
        ? Math.max(0, base - completed - progress)
        : null;
  const rate = parseRate(state.price);
  const lines =
    rp !== null && rate !== null
      ? [
          {
            key: `modifications:${category}:${country}:${unit.id}`,
            unitId: unit.id,
            name: unit.name,
            rp,
            rateCents: rate,
            kind: "modifications" as const,
            country,
            category,
            remainingBefore: rp,
            basis: state.total !== "" ? t("手动基础配件 RP") : data?.source || t("未知来源"),
          },
        ]
      : [];
  const cents = lines.length ? quoteCents(lines) : null;
  const update = (patch: Partial<PartState>) => {
    setMessage("");

    save({ ...stored, ...patch });
  };
  const report = [
    t("{0} / {1} · {2} 配件研发", [
      localize(catalog.countries[country]),
      localize(catalog.categories[category]),
      localize(vehicleName(unit)),
    ]),
    t("完整基础配件 RP：{0}", [localize(base === null ? "未知" : format(base))]),
    t("已完成配件 RP：{0}", [localize(format(completed))]),
    t("其他已投入 RP：{0}", [localize(progress === null ? "无效" : format(progress))]),
    t("待研：{0} RP", [localize(rp === null ? "未知" : format(rp))]),
    t("每万 RP：{0}", [localize(rate === null ? "未填" : (rate / 100).toFixed(2))]),
    t("价格：{0}", [localize(cents === null ? "待核对" : (cents / 100).toFixed(2))]),
    t("已完成配件：{0}", [
      localize(
        data?.items
          .filter((item) => state.completed.includes(item.id))
          .map((item) => item.name)
          .join("、") || "未勾选",
      ),
    ]),
    t("来源：{0} / {1}", [
      localize(data?.source || "手动填入"),
      localize(data?.checkedAt || "无数据时间"),
    ]),
    t("只计算此载具配件，不含载具研发、银狮和购车。"),
  ].join("\n");
  return (
    <div className="calc-main">
      <section className="calc-inputs">
        {selector}
        {personal && (
          <button className="quiet-button" onClick={() => setManual(!manual)}>
            {usePersonal ? t("切换为手动估算") : t("使用本人配件进度")}
          </button>
        )}
        {localize(
          (data?.allUnlockedByDefault || unit.premium) && (
            <label className="calc-owned-row" aria-label={t("高级载具已解锁全部配件")}>
              <input
                type="checkbox"
              disabled={usePersonal}
                checked={state.included}
                onChange={(e) => update({ included: e.target.checked })}
              />
              <span className="calc-unit-label">
                <span>{t("高级载具已解锁全部配件")}</span>
                <small>{t("默认待研 0 RP；如游戏内仍需研发，可取消并核对。")}</small>
              </span>
            </label>
          ),
        )}
        <label className="calc-field">
          {t("每万配件 RP 单价")}
          <input
            type="number"
            min="0"
            max="1000000"
            step=".01"
            placeholder={t("填写单价")}
            value={state.price}
            onChange={(e) => {
              setPriceDraft(e.target.value);
              update({ price: e.target.value });
            }}
          />
        </label>
        <label className="calc-field">
          {t("未勾选配件中已投入 RP")}
          <input
            type="number"
            min="0"
            step="1"
            disabled={usePersonal}
            value={state.progress}
            onChange={(e) => update({ progress: e.target.value })}
          />
        </label>
        <details className="calc-rules">
          <summary>{t("手动核对完整配件成本")}</summary>
          <p className="calc-note">
            {t("官方数据缺失或游戏版本不同，可填写完整基础 RP。留空使用官方数据。")}
          </p>
          <label className="calc-field">
            {t("完整配件总 RP")}
            <input
              type="number"
              min="0"
              max="10000000"
              step="1"
              placeholder={
                data?.totalRp === null || data?.totalRp === undefined
                  ? t("官方未提供")
                  : String(data.totalRp)
              }
              disabled={usePersonal}
              value={state.total}
              onChange={(e) => update({ total: e.target.value })}
            />
          </label>
        </details>
        <p className="calc-note">
          {t(
            "勾选已完成的配件会扣除其研发点。“其他已投入”仅填写未勾选配件的部分进度，避免重复扣除。",
          )}
        </p>
        <p className="calc-note">
          {localize(
            data?.checkedAt
              ? t("数据核对：{0}", [
                  localize(new Date(data.checkedAt).toLocaleDateString(getLocale())),
                ])
              : t("尚无此载具的配件数据。"),
          )}
        </p>
        {localize(
          data?.source && (
            <a className="calc-note" href={data.source} target="_blank" rel="noreferrer">
              {t("查看官方载具资料 ↗")}
            </a>
          ),
        )}
        <p className="calc-note">{localize(error || t("配件进度与单价自动保存在此浏览器。"))}</p>
      </section>
      <section className="calc-output">
        <div className="wt-parts-summary">
          <Metrics rp={rp} cents={cents} />
          <div className="cart-actions">
            <button
              className="quiet-button calc-open"
              disabled={rp === null || cents === null || rp === 0}
              onClick={() =>
                setMessage(
                  add(
                    makeItem({
                      kind: "modifications",
                      title: t("{0} · 配件研发", [localize(vehicleName(unit))]),
                      dataVersion: data?.checkedAt || catalog.checkedAt,
                      lines,
                      details: report,
                    }),
                  ),
                )
              }
            >
              {t("加入购物车")}
            </button>
            <output className="calc-note">{localize(message)}</output>
          </div>
        </div>
        <details className="wt-parts-breakdown" open={rp === null}>
          <summary>{t("估算明细")}</summary>
          <p className="calc-formula">{t("待研 RP ÷ 10,000 × 配件单价，金额四舍五入到分。")}</p>
          <output className={`calc-status ${rp === null ? "has-error" : ""}`}>
            {localize(
              rp === null
                ? t("缺少完整配件研发点，或已研 RP 无效。请核对或手动填写后报价。")
                : `${format(base!)} − ${format(completed)} − ${format(progress!)} = ${format(rp)} RP`,
            )}
            {localize(
              !data?.itemCostsComplete && (
                <p className="calc-note">
                  {t("逐项成本尚未完整匹配官方总额，暂不提供逐项扣除；可在左侧填写已投入 RP。")}
                </p>
              ),
            )}
          </output>
        </details>
        <div className="wt-parts-heading">
          <div>
            <h3>{t("配件明细 / 已完成")}</h3>
            <span>{vehicleName(unit)}</span>
          </div>
        </div>
        {localize(
          data?.items.length ? (
            <ModificationGrid
            readOnly={usePersonal}
            unitId={unit.id}
              data={data}
              included={state.included}
              allUnlockedByDefault={data.allUnlockedByDefault || unit.premium}
              completed={state.completed}
              onChange={(id, checked) =>
                update({
                  completed: checked
                    ? [...state.completed, id]
                    : state.completed.filter((value) => value !== id),
                })
              }
            />
          ) : (
            <p className="calc-note">
              {t("官方页面未列出可用的逐项配件成本；可使用左侧的完整总 RP 手动报价。")}
            </p>
          ),
        )}
      </section>
    </div>
  );
}
