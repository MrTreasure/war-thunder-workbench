import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useGaijin } from "./GaijinContext";
import { lockedResearchIds } from "./vehicle-state";
import { AppUpdateNotice } from "./components/AppUpdateNotice";
import { TreeDataVersion } from "./TreeDataVersion";
import { vehicleStore } from "./vehicle-store";
import { visibleCountryTrees } from "./owned-only-vehicles";
import { VehicleComparison } from "./VehicleComparison";
import {
  addComparedVehicle,
  comparedVehicleKey,
  removeComparedVehicles,
  setComparedVehicleBaseline,
  VEHICLE_COMPARE_LIMIT,
} from "./vehicle-compare";
import type { ComparedVehicle } from "./vehicle-compare";
import { Chevron } from "./components/Chevron";
import { useAccountWorkspace } from "./workspace-context";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { vehicleDisplayName } from "./vehicle-display-name";
import { GameSelect } from "./components/GameSelect";
import { Component, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { CartItem, Catalog, CatalogIndex, DataManifest, CountryPayload, Mode } from "./models";
import { TreeCanvas, treeLayout, modes } from "./TreeCanvas";
import { withDatamineVehicles } from "./datamine-vehicle-preview";
import { useTreePinch } from "./use-tree-pinch";
import { TREE_MIN_ZOOM, TREE_MAX_ZOOM, fitTreeZoom, stepTreeZoom } from "./tree-pinch";
import { indexTree } from "./planner";
import { VehicleCalculator } from "./VehicleCalculator";
import { TreeGarageSync } from "./TreeGarageSync";
import { ModificationCalculator } from "./Modifications";
import { Cart } from "./Cart";
import { Lineups } from "./Lineups";
import { VehicleImage } from "./VehicleImage";
import { VehicleDetails } from "./VehicleDetails";
import { Modal } from "./Modal";
import { WarThunderLoading } from "./Loading";
import { cacheLabel } from "./data-cache";
import type { CacheBackend } from "./data-cache";
import { initialSelection, rememberSelection } from "./selection";
import { object } from "./validation";
import { workbenchPage } from "./features";
import manifestData from "./generated/frontend-catalog.json";
const manifest = manifestData as DataManifest;
import { readJson, useStored } from "./storage";
import { validCart } from "./quotes";
import bootstrapData from "./generated/bootstrap.json";
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <WarThunderLoading
        title={t("界面暂时无法显示")}
        progress={{ received: 0, total: 0 }}
        error={t("界面未能正常显示，请重新加载；本地购物车会保留。")}
        retry={() => location.reload()}
      />
    ) : (
      this.props.children
    );
  }
}
const CART_KEY = "wt-workbench-cart-v1";
const WorkbenchPages = createContext<{ tree: ReactNode; lineups: ReactNode } | null>(null);
export function useWorkbenchPage(page: "tree" | "lineups") {
  const pages = useContext(WorkbenchPages);
  if (!pages) throw Error(t("工作台页面缺少共享状态。"));
  return pages[page];
}
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  useLocale();
  const workspace = useAccountWorkspace();
  const { user } = useWorkbenchAccount();
  const accountId = user?.id || "";
  const bootstrap = bootstrapData as CatalogIndex;
  const [initial] = useState(() =>
    initialSelection(bootstrap.countries, bootstrap.categories, location.search),
  );
  const [country, setCountry] = useState(initial.country);
  const [category, setCategory] = useState(initial.category);
  const [remembered, setRemembered] = useState(true);
  const page = useRouterState({
    select: (state) => workbenchPage(state.location.pathname),
  });
  const garagePage = useRouterState({
    select: (state) =>
      state.location.pathname === "/lineups/garage" ||
      state.location.pathname === "/lineups/lobby" ||
      state.location.pathname === "/tag-preview",
  });
  const currentKey = country;
  const countryEntry = manifest.countries[country] || null;
  const [loadedCountry, setLoadedCountry] = useState<{
    key: string;
    value: CountryPayload;
    complete: CountryPayload;
    cache: CacheBackend;
  } | null>(null);
  const [countryProgress, setCountryProgress] = useState<{
    key: string;
    received: number;
    total: number;
  } | null>(null);
  const [countryError, setCountryError] = useState<{ key: string; message: string } | null>(null);
  const [countryRetry, setCountryRetry] = useState(0);
  const ownedIds =
    accountId && workspace?.userId === accountId ? workspace.ownedVehicleIds : undefined;
  const [showHidden, setShowHidden] = useStored<boolean>(
    "wt-tree-all-hidden-v1",
    false,
    (v): v is boolean => typeof v === "boolean",
  );
  const visibleTrees = useMemo(() => {
    if (loadedCountry?.key !== currentKey) return null;
    return ownedIds?.size || showHidden
      ? visibleCountryTrees(loadedCountry.complete, ownedIds, showHidden)
      : loadedCountry.value.trees;
  }, [currentKey, loadedCountry, ownedIds, showHidden]);
  const P = useMemo<Catalog>(
    () => ({
      ...bootstrap,
      checkedAt:
        loadedCountry?.key === currentKey ? loadedCountry.value.checkedAt : bootstrap.checkedAt,
      sources:
        loadedCountry?.key === currentKey
          ? loadedCountry.value.sources || bootstrap.sources
          : bootstrap.sources,
      trees: Object.fromEntries(
        Object.keys(bootstrap.categories).map((kind) => [
          kind,
          Object.fromEntries(
            Object.keys(bootstrap.countries).map((nation) => [
              nation,
              nation === country
                ? withDatamineVehicles(
                    visibleTrees?.[kind] ?? null,
                    loadedCountry?.value.previewVehicles?.filter(
                      (entry) => showHidden || !entry.hiddenInGame || ownedIds?.has(entry.unit.id),
                    ),
                    kind,
                  )
                : null,
            ]),
          ),
        ]),
      ),
    }),
    [bootstrap, loadedCountry, currentKey, country, visibleTrees, ownedIds, showHidden],
  );
  useEffect(() => {
    if (
      garagePage ||
      [
        "home",
        "maps",
        "replays",
        "training",
        "stats",
        "sales",
        "collection",
        "disclaimer",
        "loadouts",
        "weakpoints",
        "more",
      ].includes(page) ||
      !country ||
      !countryEntry
    )
      return;
    let active = true;
    const receive = () => {
      const next = vehicleStore.getCountry(country);
      if (active && next?.full)
        setLoadedCountry((previous) =>
          previous?.value === next.value
            ? previous
            : { key: country, value: next.value, complete: next.complete, cache: next.saved },
        );
    };
    const unsubscribe = vehicleStore.subscribe(receive);
    receive();
    void vehicleStore
      .ensure(country)
      .then(receive)
      .catch((error) => {
        if (active)
          setCountryError({
            key: country,
            message: error instanceof Error ? error.message : t("载具资料读取失败"),
          });
      });
    const refresh = () => {
      if (!document.hidden) void vehicleStore.revalidate(country);
    };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [country, countryEntry, countryRetry, page, garagePage]);
  function chooseCountry(value: string) {
    if (value !== country) {
      setCountryError(null);
      setCountryProgress(null);
    }
    setRemembered(rememberSelection({ country: value, category }));
    setCountry(value);
  }
  function chooseCategory(value: string) {
    setRemembered(rememberSelection({ country, category: value }));
    setCategory(value);
  }
  const [mode, setMode] = useState<Mode>(initial.mode || "rb");
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [query, setQuery] = useState(initial.query || "");
  const [showResults, setShowResults] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const mobileToolsToggle = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState(initial.filter || "all");
  const [zoomPreference] = useState(() =>
    readJson<{ zoom: number; autoZoom: boolean } | null>(
      "wt-planner-v1:tree-zoom",
      null,
      (value): value is { zoom: number; autoZoom: boolean } =>
        object(value) &&
        typeof value.zoom === "number" &&
        Number.isFinite(value.zoom) &&
        value.zoom >= TREE_MIN_ZOOM &&
        value.zoom <= TREE_MAX_ZOOM &&
        typeof value.autoZoom === "boolean",
    ),
  );
  const [zoom, setZoom] = useState(zoomPreference?.zoom ?? 1);
  const [autoZoom, setAutoZoom] = useState(zoomPreference?.autoZoom ?? true);
  useEffect(() => {
    try {
      localStorage.setItem("wt-planner-v1:tree-zoom", JSON.stringify({ zoom, autoZoom }));
    } catch {
      /* Keep the selected scale usable when browser storage is unavailable. */
    }
  }, [zoom, autoZoom]);
  const [locate, setLocate] = useState(0);
  const [modal, setModal] = useState<"parts" | "vehicle" | "cart" | "image" | null>(null);
  const [comparedVehicles, setComparedVehicles] = useState<ComparedVehicle[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const comparisonEntries = comparedVehicles.map((entry) => {
    const payload = vehicleStore.getCountry(entry.country)?.value;
    const fresh = payload
      ? indexTree(payload.trees[entry.category] || null).units.get(entry.unit.id)
      : null;
    return fresh && fresh !== entry.unit ? { ...entry, unit: fresh } : entry;
  });
  const treeSearch = useRouterState({
    select: (state) =>
      state.location.search as {
        country?: string;
        category?: string;
        plan?: boolean;
        target?: string;
      },
  });
  useEffect(() => {
    if (
      page !== "tree" ||
      (!treeSearch.plan && !treeSearch.target) ||
      !treeSearch.country ||
      !treeSearch.category ||
      !Object.hasOwn(bootstrap.countries, treeSearch.country) ||
      !Object.hasOwn(bootstrap.categories, treeSearch.category)
    )
      return;
    // Apply explicit route intent after the legacy hash listener has restored its state.
    const requestedCountry = treeSearch.country;
    const requestedCategory = treeSearch.category;
    const frame = requestAnimationFrame(() => {
      setCountry(requestedCountry);
      setCategory(requestedCategory);
      setSelected(treeSearch.target || null);
      setModal(treeSearch.plan ? "vehicle" : null);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    page,
    treeSearch.country,
    treeSearch.category,
    treeSearch.plan,
    treeSearch.target,
    bootstrap,
  ]);
  const preferenceSearch = useRef(location.search);
  useEffect(() => {
    function restoreRoute() {
      setModal(null);
      setComparisonOpen(false);
      setMobileToolsOpen(false);
      const next = initialSelection(
        bootstrap.countries,
        bootstrap.categories,
        location.search,
        false,
      );
      setCountry(next.country);
      setCategory(next.category);
      setMode(next.mode || "rb");
    }
    const routeChange = () => {
      setModal(null);
      setComparisonOpen(false);
      setMobileToolsOpen(false);
      if (location.search !== preferenceSearch.current) {
        preferenceSearch.current = location.search;
        restoreRoute();
      }
    };
    window.addEventListener("hashchange", routeChange);
    window.addEventListener("popstate", routeChange);
    return () => {
      window.removeEventListener("hashchange", routeChange);
      window.removeEventListener("popstate", routeChange);
    };
  }, [bootstrap]);
  const modifications =
    loadedCountry?.key === currentKey ? loadedCountry.value.modifications : null;
  function openParts() {
    setModal("parts");
  }
  const [cart, saveCart, cartStorageError] = useStored<CartItem[]>(
    CART_KEY,
    [],
    validCart,
    undefined,
    true,
  );
  const [pulse, setPulse] = useState(0);
  const [cartError, setCartError] = useState("");
  const [full, setFull] = useState(false);
  const [fallbackFull, setFallbackFull] = useState(false);
  const viewport = useRef<HTMLElement>(null),
    search = useRef<HTMLInputElement>(null),
    countryPicker = useRef<HTMLDetailsElement>(null),
    searchWrap = useRef<HTMLDivElement>(null);
  const tree = P.trees[category][country];
  const { profile: researchProfile } = useGaijin();
  const [showUnlocked, setShowUnlocked] = useStored<boolean>(
    "wt-tree-show-unlocked-v1",
    false,
    (v): v is boolean => typeof v === "boolean",
  );
  const activeResearch = researchProfile?.current;
  const lockedIds = useMemo(() => {
    if (!researchProfile || !activeResearch || showUnlocked || !tree || !ownedIds) return;
    const progress = new Map<string, number>();
    for (const row of researchProfile.units)
      if (row.progress != null && row.progress > 0) progress.set(row.id, row.progress);
    return lockedResearchIds(
      tree,
      P.planning.gates[category]?.[country],
      ownedIds,
      progress,
      new Set(activeResearch.map((r) => r.id)),
      new Set(researchProfile.units.filter((r) => r.status === 2).map((r) => r.id)),
    );
  }, [
    tree,
    ownedIds,
    showUnlocked,
    activeResearch,
    researchProfile,
    P.planning.gates,
    category,
    country,
  ]);
  useTreePinch(
    viewport,
    zoom,
    setZoom,
    setAutoZoom,
    page === "tree" && Boolean(tree),
    `${country}:${category}`,
  );
  useEffect(() => {
    const frame = viewport.current;
    if (!frame || !tree || !autoZoom || page !== "tree") return;
    const fit = () => setZoom(fitTreeZoom(frame.clientWidth, treeLayout(tree, expanded).width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [tree, expanded, autoZoom, page]);
  const indexed = useMemo(() => indexTree(tree), [tree]);
  const researchTree =
    loadedCountry?.key === currentKey ? (loadedCountry.complete.trees[category] ?? tree) : tree;
  const all =
    tree?.ranks
      .flatMap((rank) => [...rank.research, ...rank.special])
      .flatMap((node) => node.members) || [];
  const unit = all.find((unit) => unit.id === selected);
  const canonicalSelected = selected ? indexed.aliases.get(selected) || selected : null;
  const needle = query
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
  const matches = all.filter((unit) =>
    (unit.name + (unit.nameEn || "") + unit.id)
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "")
      .includes(needle),
  );
  useEffect(() => {
    rememberSelection({ country, category, mode, filter, query });
  }, [country, category, mode, filter, query]);
  useEffect(() => {
    const next = new URLSearchParams(location.search);
    if (country) next.set("country", country);
    else next.delete("country");
    next.set("category", category);
    next.set("mode", mode);
    preferenceSearch.current = `?${next}`;
    history.replaceState(history.state, "", `${location.pathname}?${next}${location.hash}`);
  }, [country, category, mode]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modal || page !== "tree" || document.querySelector("dialog[open]")) return;
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement).tagName)
      ) {
        e.preventDefault();
        setMobileToolsOpen(true);
        requestAnimationFrame(() => search.current?.focus());
      }
      if (e.key === "Escape") {
        if (mobileToolsOpen && mobileToolsToggle.current?.offsetParent)
          mobileToolsToggle.current.focus();
        setMobileToolsOpen(false);
        setSelected(null);
        setShowResults(false);
        setFallbackFull(false);
      }
    };
    const click = (e: MouseEvent) => {
      if (!countryPicker.current?.contains(e.target as Node) && countryPicker.current)
        countryPicker.current.open = false;
      if (!searchWrap.current?.contains(e.target as Node)) setShowResults(false);
    };
    const fullscreen = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("keydown", key);
    document.addEventListener("click", click);
    document.addEventListener("fullscreenchange", fullscreen);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("click", click);
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, [modal, page, mobileToolsOpen]);
  const countryKeys = (event: import("react").KeyboardEvent) => {
    const picker = countryPicker.current;
    if (!picker) return;
    const items = [...picker.querySelectorAll<HTMLButtonElement>(".country-option")];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      picker.open = false;
      picker.querySelector("summary")?.focus();
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      picker.open = true;
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : current < 0
              ? 0
              : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  };
  const reset = () => {
    setSelected(null);
    setExpanded(new Set());
    setQuery("");
    setShowResults(false);
    viewport.current?.scrollTo(0, 0);
  };
  const select = (id: string, find = false) => {
    setSelected(id);
    const node = tree?.ranks
      .flatMap((rank) => [...rank.research, ...rank.special])
      .find((node) => node.members.some((unit) => unit.id === id));
    if (node && node.members[0].id !== id)
      setExpanded((previous) => new Set([...previous, node.id]));
    setShowResults(false);
    if (find) {
      setMobileToolsOpen(false);
      setFilter("all");
      setLocate((previous) => previous + 1);
    }
  };
  const toggle = (id: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  function add(item: CartItem) {
    if (cart.some((old) => old.fingerprint === item.fingerprint))
      return t("这份报价已经在购物车中。");
    if (cart.length >= 500) return t("购物车已满，请导出备份并移除部分报价。");
    const replacing =
      item.kind === "modifications" &&
      cart.some((old) => old.kind === "modifications" && old.lines[0]?.key === item.lines[0]?.key);
    const next = [
      ...cart.filter(
        (old) =>
          !(
            item.kind === "modifications" &&
            old.kind === "modifications" &&
            old.lines[0]?.key === item.lines[0]?.key
          ),
      ),
      item,
    ];
    try {
      if (!saveCart(next)) return t("保存失败：请检查云端同步状态。");
      setPulse((value) => value + 1);
      setCartError("");
      return replacing ? t("已更新购物车中的配件报价 ✓") : t("已加入购物车 ✓");
    } catch {
      return t("保存失败：浏览器存储不可用或已满。请先导出购物车，报价尚未加入。");
    }
  }
  function remove(id: string) {
    const next = cart.filter((item) => item.id !== id);
    try {
      if (!saveCart(next)) {
        setCartError(t("移除未完成，请检查云端同步状态。"));
        return;
      }
      setCartError("");
    } catch {
      setCartError(t("浏览器保存失败，条目尚未移除。"));
    }
  }
  async function fullscreen() {
    if (full) {
      await document.exitFullscreen();
      return;
    }
    if (fallbackFull) {
      setFallbackFull(false);
      return;
    }
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      setFallbackFull(true);
    }
  }
  const path: string[] = [];
  let pathId = canonicalSelected;
  const seen = new Set<string>();
  while (pathId && !seen.has(pathId)) {
    seen.add(pathId);
    path.unshift(pathId);
    pathId = indexed.parents.get(pathId) || null;
  }
  const groups = tree?.ranks.flatMap((rank) => rank.research).filter((node) => node.group) || [];
  const allOpen = groups.length > 0 && groups.every((node) => expanded.has(node.id));
  const lineupsPage = (
    <Lineups
      catalog={bootstrap}
      defaultBattle={
        category === "aviation"
          ? "air"
          : category === "ground" || category === "helicopters"
            ? "ground"
            : "naval"
      }
      country={country}
      payload={loadedCountry?.key === currentKey ? loadedCountry.value : null}
      {...{ chooseCountry, mode, setMode }}
      progress={countryProgress?.key === currentKey ? countryProgress : { received: 0, total: 0 }}
      error={countryError?.key === currentKey ? countryError.message : undefined}
      retry={() => {
        setCountryError(null);
        setCountryProgress(null);
        setCountryRetry((value) => value + 1);
      }}
    />
  );
  const treePage = (
    <div className={`app-shell ${fallbackFull ? "fullscreen-fallback" : ""}`}>
      <section className="workbench-header" aria-label={t("科技树筛选与操作")}>
        <div className="mobile-tree-controls">
          <Link
            to="/home"
            preload={false}
            className="mobile-tree-back"
            aria-label={t("返回我的工作台")}
            title={t("返回我的工作台")}
          >
            <Chevron />
            <span>{t("返回")}</span>
          </Link>
          <button
            ref={mobileToolsToggle}
            className="mobile-tools-toggle"
            aria-expanded={mobileToolsOpen}
            aria-controls="tree-tools"
            onClick={() => {
              setMobileToolsOpen(!mobileToolsOpen);
              setShowResults(false);
              if (countryPicker.current) countryPicker.current.open = false;
            }}
          >
            <span>
              <strong>{t("筛选与操作")}</strong>
              <small>
                {t(P.countries[country] || "选择国家")} · {t(P.categories[category])} ·{" "}
                {mode.toUpperCase()}
                {query ? ` · 搜索：${query}` : filter !== "all" ? t(" · 已筛选") : ""}
              </small>
            </span>
            <span className="mobile-tools-label">{mobileToolsOpen ? t("收起") : t("展开")}</span>
            <Chevron className="mobile-tools-chevron" />
          </button>
        </div>
        <div className="tool-panel" id="tree-tools" data-expanded={mobileToolsOpen}>
          <nav className="control-row" aria-label={t("国家与军种")}>
            <div className="nation-picker">
              <details className="country-dropdown" ref={countryPicker}>
                <summary
                  onKeyDown={countryKeys}
                  className="country-trigger"
                  aria-label={t("选择国家：{0}", [t(P.countries[country] || "未选择")])}
                >
                  {country && <img className="country-flag" alt="" src={P.flags[country]} />}
                  <span>{t(P.countries[country] || "选择国家")}</span>
                  <Chevron className="country-chevron" />
                </summary>
                <div className="country-options">
                  {Object.entries(P.countries).map(([id, name]) => (
                    <button
                      className="country-option"
                      onKeyDown={countryKeys}
                      key={id}
                      aria-pressed={country === id}
                      onClick={() => {
                        reset();
                        chooseCountry(id);
                        if (countryPicker.current) {
                          countryPicker.current.open = false;
                          countryPicker.current.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      <img className="country-flag" alt="" src={P.flags[id]} />
                      <span>{t(name)}</span>
                      <span className="country-selected">{country === id ? "✓" : ""}</span>
                    </button>
                  ))}
                </div>
              </details>
            </div>
            <div className="control-divider" />
            <div className="category-tabs">
              {Object.entries(P.categories).map(([id, name]) => (
                <button
                  aria-pressed={category === id}
                  key={id}
                  onClick={() => {
                    reset();
                    chooseCategory(id);
                  }}
                >
                  {t(name)}
                </button>
              ))}
            </div>
            <div className="tree-status">
              <div>
                <strong>
                  {t(P.countries[country] || "选择国家")} / {t(P.categories[category])}
                </strong>
                <span>
                  {tree
                    ? t("{0} 辆常规研发 · {1} 辆独立获取", [
                        tree.counts.research,
                        tree.counts.special,
                      ])
                    : !country
                      ? t("选定国家后读取资料")
                      : countryEntry && loadedCountry?.key !== currentKey
                        ? t("正在读取该国全部资料")
                        : t("暂无官方研发树")}
                </span>
              </div>
              <div className="legend">
                <span>
                  <i className="legend-line" />
                  {t("前置研发")}
                </span>
                <span>
                  <i className="legend-folder" />
                  {t("折叠组")}
                </span>
                <span>
                  <i className="legend-gold" />
                  {t("独立获取")}
                </span>
                <span>{t("左上金色条纹：新载具")}</span>
              </div>
            </div>
          </nav>
          <section className="controls">
            <div className="utility-row">
              <div className="search-wrap" ref={searchWrap}>
                <label className="search">
                  <input
                    aria-label={t("搜索载具")}
                    ref={search}
                    type="search"
                    placeholder={t("搜索载具 / 定位路线")}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setShowResults(true);
                    }}
                    onFocus={() => setShowResults(Boolean(query))}
                  />
                  <kbd>/</kbd>
                </label>
                {showResults && query && (
                  <div className="search-results">
                    {matches.slice(0, 9).map((unit) => (
                      <button key={unit.id} onClick={() => select(unit.id, true)}>
                        <span>{vehicleDisplayName(unit.name)}</span>
                        <small>Rank {unit.rank}</small>
                      </button>
                    ))}
                    <p>
                      {matches.length}
                      {t("个匹配；点击定位并高亮路线。")}
                    </p>
                  </div>
                )}
              </div>
              <label className="compact-field">
                {t("高亮权重")}
                <GameSelect value={mode} onValueChange={(value) => setMode(value as Mode)}>
                  {(Object.entries(modes) as [Mode, string][]).map(([id, name]) => (
                    <option value={id} key={id}>
                      {t(name)} {id.toUpperCase()}
                    </option>
                  ))}
                </GameSelect>
              </label>
              <label className="compact-field">
                {t("右侧载具")}
                <GameSelect value={filter} onValueChange={(value) => setFilter(value)}>
                  <option value="all">{t("全部特殊载具")}</option>
                  <option value="premium">{t("高级载具")}</option>
                  <option value="gold">{t("金币车")}</option>
                  <option value="pack">{t("礼包车")}</option>
                  <option value="squadron">{t("联队载具")}</option>
                  <option value="other">{t("活动 / 其他")}</option>
                </GameSelect>
              </label>
              <button className="quiet-button calc-open" disabled={!tree} onClick={openParts}>
                {t("研发配件")}
              </button>
              <button
                className="quiet-button calc-open"
                disabled={!tree}
                onClick={() => setModal("vehicle")}
              >
                {t("研发载具")}
              </button>
              <button className="quiet-button cart-button" onClick={() => setModal("cart")}>
                {t("购物车")}{" "}
                <span className="cart-badge" key={pulse}>
                  {cart.length}
                </span>
              </button>
              <TreeGarageSync />
              <button
                className="quiet-button"
                aria-pressed={showHidden}
                onClick={() => setShowHidden(!showHidden)}
              >
                {showHidden ? t("仅显示已拥有的隐藏载具") : t("展示全部隐藏载具")}
              </button>
              {researchProfile && (
                <button
                  className="quiet-button"
                  aria-pressed={showUnlocked}
                  onClick={() => setShowUnlocked(!showUnlocked)}
                >
                  {showUnlocked ? t("显示研发锁定") : t("全部显示为可研发")}
                </button>
              )}
              <button
                className="quiet-button"
                disabled={!tree}
                onClick={() =>
                  setExpanded(allOpen ? new Set() : new Set(groups.map((node) => node.id)))
                }
              >
                {allOpen ? t("收起折叠组") : t("展开折叠组")}
              </button>
              <button
                className="quiet-button wt-vehicle-compare-trigger"
                onClick={() => setComparisonOpen(true)}
                aria-haspopup="dialog"
              >
                {t("载具对比")}{" "}
                <span className="cart-badge">
                  {comparedVehicles.length} / {VEHICLE_COMPARE_LIMIT}
                </span>
              </button>
              <div className="zoom-control">
                <button
                  aria-label={t("缩小")}
                  disabled={zoom <= TREE_MIN_ZOOM}
                  onClick={() => {
                    setAutoZoom(false);
                    setZoom((value) => stepTreeZoom(value, -0.1));
                  }}
                >
                  −
                </button>
                <output>{Math.round(zoom * 100)}%</output>
                <button
                  onClick={() => setAutoZoom(true)}
                  aria-pressed={autoZoom}
                  title={t("适应窗口")}
                  aria-label={t("适应窗口")}
                >
                  <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path
                      d="M3 7V3h4m6 0h4v4M3 13v4h4m6 0h4v-4M7 7h6v6H7z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                <button
                  aria-label={t("放大")}
                  disabled={zoom >= TREE_MAX_ZOOM}
                  onClick={() => {
                    setAutoZoom(false);
                    setZoom((value) => stepTreeZoom(value, 0.1));
                  }}
                >
                  ＋
                </button>
              </div>
              <button className="quiet-button" onClick={() => void fullscreen()}>
                {full || fallbackFull ? t("退出全屏") : t("⛶ 全屏")}
              </button>
            </div>
          </section>
          <div className="mobile-tools-source">
            <TreeDataVersion
              payload={loadedCountry?.key === currentKey ? loadedCountry.value : null}
            />
          </div>
          <button
            className="quiet-button mobile-tools-done"
            onClick={() => {
              setMobileToolsOpen(false);
              setShowResults(false);
              if (countryPicker.current) countryPicker.current.open = false;
              mobileToolsToggle.current?.focus();
            }}
          >
            {t("收起并查看科技树")}
          </button>
        </div>
      </section>
      <main
        className="viewport tree-viewport"
        ref={viewport}
        data-tree-gestures={tree ? "true" : undefined}
        aria-label={t("可上下左右滚动的研发树")}
      >
        {!country ? (
          <section className="nation-landing">
            <div className="nation-landing-copy">
              <img
                src="https://warthunder.com/assets/img/svg/logo-wt.svg"
                width={167}
                height={80}
                alt="War Thunder"
              />
              <h2>{t("选择你的研发国家")}</h2>
              <p>{t("选定后一次读取该国所有军种与配件资料，下次自动恢复。")}</p>
            </div>
            <div className="nation-grid">
              {Object.entries(P.countries).map(([id, name]) => (
                <button
                  className="nation-choice"
                  key={id}
                  onClick={() => {
                    reset();
                    chooseCountry(id);
                  }}
                >
                  <img src={P.flags[id]} alt="" />
                  <span>{t(name)}</span>
                  <small>{t("查看研发树 →")}</small>
                </button>
              ))}
            </div>
          </section>
        ) : countryEntry && loadedCountry?.key !== currentKey ? (
          <WarThunderLoading
            compact
            title={`载入${P.countries[country]}全部载具资料`}
            progress={
              countryProgress?.key === currentKey ? countryProgress : { received: 0, total: 0 }
            }
            error={countryError?.key === currentKey ? countryError.message : undefined}
            retry={
              countryError?.key === currentKey
                ? () => {
                    setCountryError(null);
                    setCountryProgress(null);
                    setCountryRetry((value) => value + 1);
                  }
                : undefined
            }
          />
        ) : tree ? (
          <TreeCanvas
            ownedVehicleIds={ownedIds}
            lockedIds={lockedIds}
            {...{ tree, catalog: P, mode, selected, query, expanded, toggle, zoom, filter, locate }}
            onSelect={select}
          />
        ) : (
          <div className="empty-state">
            <span>{t("暂无此军种")}</span>
            <h2>{t("官方 Wiki 尚未列出这棵研发树")}</h2>
            <p>{t("切换国家或军种继续查看。")}</p>
          </div>
        )}
        <footer className="footnote">
          <div className="footnote-intro">
            <p>
              {t("从上往下沿箭头研发；折叠组可以展开。AB / RB / SB 切换后显示当前模式权重。配件与载具分别计价，出击队列和购物车本地保存。")}</p>
            <TreeDataVersion
              payload={loadedCountry?.key === currentKey ? loadedCountry.value : null}
            />
          </div>
          <div>
            <span>{tree?.edges.length || 0} {t("条分支连线")}</span>
            {selected && <button onClick={() => setSelected(null)}>{t("清除路线高亮")}</button>}
            <span>
              {loadedCountry?.key === currentKey
                ? cacheLabel(loadedCountry.cache)
                : t("选定国家后读取资料")}
              {!remembered ? t(" · 无法记住选择") : ""}
              {t("· 数据以游戏内为准")}
            </span>
          </div>
        </footer>
        {unit && (
          <Modal
            className="vehicle-detail-dialog"
            close={() => setSelected(null)}
            subtitle={t("性能、武器与研发资料")}
            title={
              <a
                className="detail-title-link"
                href={`https://wiki.warthunder.com/unit/${encodeURIComponent(unit.id)}`}
                target="_blank"
                rel="noreferrer"
              >
                {vehicleDisplayName(unit.name)} <span aria-hidden="true">↗</span>
              </a>
            }
          >
            <VehicleDetails
              unit={unit}
              modifications={modifications?.[unit.id]}
              catalog={P}
              country={country}
              category={category}
              mode={mode}
              path={path
                .map((id) => indexed.units.get(id))
                .filter((value): value is NonNullable<typeof value> => !!value)}
              onImage={() => setModal("image")}
              onVehicle={() => setModal("vehicle")}
              onParts={openParts}
              onSelect={setSelected}
              onCompare={
                !comparedVehicles.length || comparedVehicles[0].category === category
                  ? () =>
                      setComparedVehicles((old) =>
                        addComparedVehicle(old, { unit, country, category }),
                      )
                  : undefined
              }
              comparisonAdded={comparedVehicles.some(
                (entry) => comparedVehicleKey(entry) === `${country}:${unit.id}`,
              )}
              comparisonFull={comparedVehicles.length >= VEHICLE_COMPARE_LIMIT}
            />
          </Modal>
        )}
      </main>
      {(cartError || cartStorageError) && (
        <p role="alert" className="cart-error">
          {cartError || cartStorageError}
        </p>
      )}
      {modal === "image" && unit && (
        <Modal
          className="vehicle-image-modal"
          title={vehicleDisplayName(unit.name)}
          subtitle={t("官方载具大图")}
          close={() => setModal(null)}
        >
          <VehicleImage key={unit.id} unit={unit} />
        </Modal>
      )}
      {modal === "parts" && tree && modifications && (
        <ModificationCalculator
          {...{ catalog: P, modifications, tree, country, category, selected, add }}
          close={() => setModal(null)}
        />
      )}{" "}
      {modal === "vehicle" &&
        researchTree &&
        (accountId && (workspace?.userId !== accountId || !workspace.ready) ? (
          <Modal title={t("正在读取云端研发计划")} close={() => setModal(null)}>
            <p className="calc-note">
              {t("请等待账号数据读取完成。如读取失败，可从用户名菜单打开云端数据重试。")}
            </p>
          </Modal>
        ) : (
          <VehicleCalculator
            key={`${accountId || "guest"}:${country}:${category}:${selected || "saved"}`}
            {...{ catalog: P, country, category, selected, add }}
            tree={researchTree}
            visibleTree={tree ?? researchTree}
            close={() => setModal(null)}
          />
        ))}{" "}
      {modal === "cart" && (
        <Cart
          items={cart}
          remove={remove}
          error={cartError || cartStorageError}
          close={() => setModal(null)}
        />
      )}
      {comparisonOpen && (
        <VehicleComparison
          entries={comparisonEntries}
          catalog={P}
          initialMode={mode === "ab" ? "ab" : "rb"}
          close={() => setComparisonOpen(false)}
          onRemove={(keys) => setComparedVehicles((old) => removeComparedVehicles(old, keys))}
          onSetBaseline={(key) =>
            setComparedVehicles((old) => setComparedVehicleBaseline(old, key))
          }
        />
      )}
    </div>
  );
  return (
    <WorkbenchPages.Provider value={{ tree: treePage, lineups: lineupsPage }}>
      <AppUpdateNotice country={page === "tree" || page === "lineups" ? country : undefined} />
      {children}
    </WorkbenchPages.Provider>
  );
}
