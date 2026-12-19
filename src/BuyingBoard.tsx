import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAccountWorkspace } from "./workspace-context";
import { useStored } from "./storage";
import { saleWatchKey, saleWatchEnvelope, normalizeSaleWatch } from "./sale-watch-storage";
import { readSaleVehicles } from "./sale-calendar-api";
import { isSaleWatchVehicle } from "./sale-calendar-model";
import bootstrap from "./generated/bootstrap.json";
import { GameSelect } from "./components/GameSelect";
import { GameTabs } from "./components/GameTabs";
import { statsRequest } from "./player-stats-api";
import { useVehicleCatalog } from "./vehicle-catalog";
import { VehicleTile } from "./VehicleTile";
import { BuyingTrend } from "./BuyingTrend";
import { hasRecommendationPreview } from "./buying-recommendation-preview";
import { BuyingRecommendations } from "./BuyingRecommendations";
import {
  boardNumber,
  buyingComparison,
  buyingDetailLimit,
  buyingSections,
  buyingTreeLink,
  displayDate,
  latestBuyingSnapshotDays,
  measure,
  metrics,
  modes,
  rankVehicles,
} from "./buying-board-model";
import type { BoardSection, BuyingSnapshot, MetricName, Mode, Row } from "./buying-board-model";
import "./buying-board.css";

type Board = {
  sections?: unknown;
  items: BuyingSnapshot[];
  snapshot: {
    id: string;
    result: { sampleAccounts: number; asOf: string; vehicles: Row[] };
  } | null;
};
export type BuyingCartAction = (row: Pick<Row, "id" | "country" | "category">) => {
  disabled: boolean;
  label: string;
  add: () => Promise<void>;
};
const ranks = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"].map((rank) => [
  rank,
  `${rank} 级`,
]);

export function BuyingSelect({
  label,
  value,
  change,
  options,
  all,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  options: readonly (readonly [string, string] | string[])[];
  all?: string;
}) {
  useLocale();
  return (
    <label className="wt-buying-select">
      <span>{label}</span>
      <GameSelect
        countryFlags={label.includes("国家")}
        aria-label={label}
        value={value}
        onValueChange={change}
      >
        {all && <option value="all">{all}</option>}
        {options.map(([key, caption]) => (
          <option key={key} value={key}>
            {caption}
          </option>
        ))}
      </GameSelect>
    </label>
  );
}

function useBuyingCart(): BuyingCartAction {
  const workspace = useAccountWorkspace();
  const [stored, save] = useStored<unknown[]>(
    saleWatchKey,
    [],
    saleWatchEnvelope,
    normalizeSaleWatch,
    true,
  );
  const watch = normalizeSaleWatch(stored);
  const owner = workspace?.userId;
  const ready = !owner || !!(workspace?.ready && workspace.consented);
  const latest = useRef({ watch, owner, ready, save });
  useEffect(() => {
    latest.current = { watch, owner, ready, save };
  });
  return (row) => {
    const present = watch.some((vehicle) => vehicle.id === row.id);
    return {
      disabled: !ready || watch.length >= 60 || present,
      label: present
        ? "已在购物车"
        : !ready
          ? "购物车尚未就绪"
          : watch.length >= 60
            ? "购物车已满"
            : "加入购物车",
      add: async () => {
        const query = new URLSearchParams({
          country: row.country,
          category: row.category,
          q: row.id,
        });
        const { items } = await readSaleVehicles(query.toString());
        const vehicle = items.find((item) => item.id === row.id && isSaleWatchVehicle(item));
        const current = latest.current;
        if (current.owner !== owner || !current.ready)
          throw Error("账号或购物车状态已变更，请重试。");
        if (!vehicle) throw Error("当前购物车目录没有这辆载具。");
        if (current.watch.some((item) => item.id === row.id)) return;
        if (current.watch.length >= 60) throw Error("购物车已满。");
        if (!current.save([...current.watch, vehicle])) throw Error("购物车未保存，请重试。");
      },
    };
  };
}

export function BuyingBoard() {
  useLocale();
  const cart = useBuyingCart();
  const tabsId = useId();
  const snapshotTabsId = tabsId + "-snapshots";
  const [board, setBoard] = useState<Board>();
  const [snapshot, setSnapshot] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [pane, setPane] = useState<"ranks" | "recommendations">(() =>
    hasRecommendationPreview() ? "recommendations" : "ranks",
  );
  const [metric, setMetric] = useState<MetricName>("owners");
  const [mode, setMode] = useState<Mode>("rb");
  const [sectionId, setSectionId] = useState<string>();
  const [category, setCategory] = useState("all");
  const [role, setRole] = useState("all");
  const [country, setCountry] = useState("all");
  const [rank, setRank] = useState("all");
  const [trend, setTrend] = useState<{ row: Row; name: string; metric: MetricName; mode: Mode }>();
  useEffect(() => {
    const request = new AbortController();
    void statsRequest<Board>(
      snapshot ? `buying-board?snapshot=${encodeURIComponent(snapshot)}` : "buying-board",
      undefined,
      request.signal,
    ).then(
      (value) => {
        if (!request.signal.aborted) setBoard(value);
      },
      (failure: unknown) => {
        if (!request.signal.aborted)
          setError(failure instanceof Error ? failure.message : "榜单暂不可用");
      },
    );
    return () => request.abort();
  }, [snapshot, reload]);
  const result = board?.snapshot?.result;
  const snapshotDays = latestBuyingSnapshotDays(board?.items);
  const activeSnapshot = snapshot || board?.snapshot?.id || "";
  const hasSnapshotTabs = snapshotDays.some(({ id }) => id === activeSnapshot);
  const configuredSections = buyingSections(board?.sections);
  const selectedSection = configuredSections.find((section) => section.id === sectionId);
  const scoped = (result?.vehicles || []).filter(
    (row) =>
      (category === "all" || row.category === category) &&
      (country === "all" || row.country === country),
  );
  const detailed = scoped.filter(
    (row) =>
      (!selectedSection?.channel || row.channel === selectedSection.channel) &&
      (rank === "all" || (row.rank || "unknown") === rank),
  );
  const roles = [...new Set(detailed.flatMap((row) => (row.role ? [row.role] : [])))].sort();
  const effectiveRole = roles.includes(role) ? role : "all";
  const top = selectedSection
    ? rankVehicles(
        detailed.filter((row) => effectiveRole === "all" || row.role === effectiveRole),
        mode,
        metric,
        buyingDetailLimit,
      )
    : [];
  const sections = configuredSections.map((section) => ({
    section,
    rows: rankVehicles(
      section.channel ? scoped.filter((row) => row.channel === section.channel) : scoped,
      section.mode,
      section.metric,
      section.homeLimit,
    ),
  }));
  const facts = useVehicleCatalog(
    (selectedSection ? top : sections.flatMap(({ rows }) => rows)).map(({ country }) => country),
  );
  const loading = !board || (snapshot !== "" && snapshot !== board.snapshot?.id);

  function switchSection(next?: BoardSection) {
    setSectionId(next?.id);
    setMetric(next?.metric ?? "owners");
    setMode(next?.mode ?? "rb");
    setRank("all");
    setRole("all");
  }
  function renderRows(rows: Row[], activeMetric: MetricName, activeMode: Mode) {
    return rows.length ? (
      <ol
        className={selectedSection ? "wt-buying-ranks wt-buying-ranks-detail" : "wt-buying-ranks"}
      >
        {rows.map((row, index) => {
          const sample = measure(row, activeMode, activeMetric);
          const unit = { id: row.id, name: row.id, rank: row.rank, ...facts.get(row.id) };
          const value = boardNumber(sample?.value ?? row.owners, activeMetric);
          return (
            <li key={row.id}>
              <span className="wt-buying-place" aria-label={`第 ${index + 1} 名`}>
                {index + 1}
              </span>
              <VehicleTile
                unit={unit}
                country={row.country}
                mode={activeMode === "ab" ? "ab" : "rb"}
                href={buyingTreeLink(row)}
                showRank
              />
              <button
                className="wt-buying-value"
                type="button"
                aria-label={`${unit.name} ${metrics[activeMetric]} ${value}，查看趋势`}
                onClick={() =>
                  setTrend({ row, name: unit.name, metric: activeMetric, mode: activeMode })
                }
              >
                <strong>
                  {value}
                  {!sample && t(" 人")}
                </strong>
                <small>
                  {sample
                    ? `${sample.players} 人 · ${sample.battles} 场`
                    : boardNumber(row.ownershipRate, "winRate")}
                </small>
                <small>{t("查看趋势 ↗")}</small>
              </button>
              {selectedSection && (
                <dl className="wt-buying-compare">
                  {buyingComparison(row, activeMode, activeMetric).map(({ metric: key, value }) => (
                    <div key={key}>
                      <dt>{metrics[key]}</dt>
                      <dd>{value === null ? "—" : boardNumber(value, key)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ol>
    ) : (
      <p className="wt-buying-note">{t("该筛选下暂无达到统计门槛的载具。")}</p>
    );
  }
  return (
    <main className="wt-buying-page">
      <header className="wt-buying-page-heading">
        <Link to="/more" preload={false}>
          {t("← 更多功能")}
        </Link>
        <h2>{t("什么值得买")}</h2>
      </header>
      <div className="wt-buying-body">
        <GameTabs<"ranks" | "recommendations">
          id={tabsId}
          label={t("什么值得买")}
          value={pane}
          items={[
            { value: "ranks", label: t("载具榜单") },
            { value: "recommendations", label: t("智能推荐") },
          ]}
          onValueChange={setPane}
          className="wt-buying-tabs"
        />
        <div
          id={tabsId + "-recommendations-panel"}
          role="tabpanel"
          aria-labelledby={tabsId + "-recommendations-tab"}
          hidden={pane !== "recommendations"}
        >
          {pane === "recommendations" && (
            <BuyingRecommendations rows={result?.vehicles} countryNames={bootstrap.countries} />
          )}
        </div>
        <div
          id={tabsId + "-ranks-panel"}
          className="wt-buying-tabpanel"
          role="tabpanel"
          aria-labelledby={tabsId + "-ranks-tab"}
          hidden={pane !== "ranks"}
        >
          {pane === "ranks" && hasSnapshotTabs && (
            <GameTabs
              id={snapshotTabsId}
              panelId={snapshotTabsId + "-panel"}
              label={t("榜单快照")}
              value={activeSnapshot}
              items={snapshotDays.map(({ id, game_version, date }) => ({
                value: id,
                label: game_version + " · " + date,
              }))}
              onValueChange={(value) => {
                if (value !== activeSnapshot) {
                  setError("");
                  setSnapshot(value);
                }
              }}
              className="wt-buying-tabs"
            />
          )}
          {pane === "ranks" && (
            <div
              id={hasSnapshotTabs ? snapshotTabsId + "-panel" : undefined}
              className="wt-buying-tabpanel"
              role={hasSnapshotTabs ? "tabpanel" : undefined}
              aria-labelledby={
                hasSnapshotTabs ? snapshotTabsId + "-" + activeSnapshot + "-tab" : undefined
              }
              aria-busy={loading && !error}
            >
              {error ? (
                <p role="alert">
                  {error}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setReload((value) => value + 1);
                    }}
                  >
                    {t("重试")}
                  </button>
                </p>
              ) : (
                loading && <output>{t("正在读取榜单…")}</output>
              )}
              {board && !result && !loading && !error && <p>{t("暂无已发布榜单。")}</p>}
              {result && !loading && !error && (
                <>
                  <div className="wt-buying-summary">
                    <strong>
                      {result.sampleAccounts.toLocaleString("zh-CN")} {t("个样本账号")}
                    </strong>
                    {!selectedSection && (
                      <span className="wt-buying-scope-count">
                        {t("当前范围")}
                        {scoped.length.toLocaleString("zh-CN")} {t("辆候选载具")}
                      </span>
                    )}
                    <span>
                      {hasSnapshotTabs
                        ? t("不代表全服数据")
                        : `统计截至 ${displayDate(result.asOf)} · 不代表全服数据`}
                    </span>
                  </div>
                  {selectedSection && (
                    <div className="wt-buying-section-head">
                      <h3>
                        {selectedSection.title} · Top {buyingDetailLimit}
                      </h3>
                      <button type="button" onClick={() => switchSection()}>
                        {t("返回概览")}
                      </button>
                    </div>
                  )}
                  <div className="wt-buying-filters">
                    <BuyingSelect
                      label={t("国家")}
                      value={country}
                      change={(value) => {
                        setCountry(value);
                        setRole("all");
                      }}
                      options={Object.entries(bootstrap.countries)}
                      all="全部国家"
                    />
                    <BuyingSelect
                      label={t("军种")}
                      value={category}
                      change={(value) => {
                        setCategory(value);
                        setRole("all");
                      }}
                      options={Object.entries(bootstrap.categories)}
                      all="全部军种"
                    />
                    {selectedSection && (
                      <>
                        <BuyingSelect
                          label={t("排行指标")}
                          value={metric}
                          change={(value) => setMetric(value as MetricName)}
                          options={Object.entries(metrics)}
                        />
                        <BuyingSelect
                          label={t("战斗模式")}
                          value={mode}
                          change={(value) => setMode(value as Mode)}
                          options={Object.entries(modes)}
                        />
                        <BuyingSelect
                          label={t("等级")}
                          value={rank}
                          change={(value) => {
                            setRank(value);
                            setRole("all");
                          }}
                          options={[...ranks, ["unknown", t("未知")]]}
                          all="全部等级"
                        />
                        <BuyingSelect
                          label={t("载具种类")}
                          value={effectiveRole}
                          change={setRole}
                          options={roles.map((key) => [
                            key,
                            (bootstrap.roles as Record<string, string>)[key] || key,
                          ])}
                          all="全部种类"
                        />
                      </>
                    )}
                  </div>
                  {selectedSection ? (
                    renderRows(top, metric, mode)
                  ) : (
                    <div className="wt-buying-overview">
                      {sections.map(({ section, rows }) => (
                        <section key={section.id}>
                          <div className="wt-buying-section-head">
                            <h3>
                              {section.title} <span className="wt-buying-top">TOP</span>
                            </h3>
                            <button type="button" onClick={() => switchSection(section)}>
                              {t("查看榜单")}
                            </button>
                          </div>
                          {renderRows(rows, section.metric, section.mode)}
                        </section>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {trend && (
        <BuyingTrend
          key={trend.row.id}
          {...trend}
          close={() => setTrend(undefined)}
          cart={trend.row.channel === "market" ? undefined : cart(trend.row)}
        />
      )}
    </main>
  );
}
