import { FavoriteCount } from "./components/FavoriteCount";
import { useAppUpdateGuard } from "./app-update-react";
import { createPortal } from "react-dom";
import { useLineupCounts } from "./use-lineup-counts";
import { filterSavedLineups, savedLineupEntries } from "./lineup-list";
import type { LineupSort } from "./lineup-list";
import { lineupReference, lineupFavorites, useReferences } from "./plan-favorites";
import { communityRequest } from "./lineup-community-api";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { LineupShareTools } from "./LineupShareTools";
import { useRouterState } from "@tanstack/react-router";
import { VehicleTile } from "./VehicleTile";
import cardTheme from "../data/vehicle-card-theme.json";
import type { CSSProperties } from "react";
import { Chevron } from "./components/Chevron";
import { LineupNavigation } from "./components/LineupNavigation";
import { GameSelect } from "./components/GameSelect";
import {
  LineupSummary,
  LineupSummaryRatings,
  LineupRatingsView,
  LineupRulesNotes,
} from "./LineupOverview";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CatalogIndex, CountryPayload, Mode } from "./models";
import type { DownloadProgress } from "./data-loader";
import { LineupRoster } from "./LineupRoster";
import { Modal } from "./Modal";
import { rankNumber } from "./planner";
import { WarThunderLoading } from "./Loading";
import { useStored } from "./storage";
import { modes } from "./TreeCanvas";
import {
  lineupCardRating,
  inferBattle,
  lineupIndex,
  lineupVehicleKind,
  lineupRatings,
  validLineups,
} from "./lineups";
import type { BattleType, Lineup } from "./lineups";

const removeFavorite = (id: string) =>
  communityRequest("posts/" + id + "/favorite", { favorite: false });
const battleNames: Record<BattleType, string> = { air: "空战", ground: "陆战", naval: "海战" };
export function Lineups({
  catalog,
  country,
  payload,
  chooseCountry,
  defaultBattle,
  mode: selectedMode,
  setMode,
  progress,
  error,
  retry,
}: {
  catalog: CatalogIndex;
  country: string;
  payload: CountryPayload | null;
  chooseCountry: (country: string) => void;
  defaultBattle: BattleType;
  mode: Mode;
  setMode: (mode: Mode) => void;
  progress: DownloadProgress;
  error?: string;
  retry: () => void;
}) {
  const account = useWorkbenchAccount();
  const readFavorites = useMemo(
    () => (signal: AbortSignal) => lineupFavorites(communityRequest, signal, country),
    [country],
  );
  const favorites = useReferences(
    account.session?.user?.id
      ? `${account.session.user.id}:${account.identityVersion}:${country}`
      : "",
    readFavorites,
    removeFavorite,
  );
  const { counts, reportCount } = useLineupCounts(catalog.countries, catalog.lineup.maxSlots);
  const countryLabel = (id: string) =>
    catalog.countries[id] ? (
      <span className="lineup-country-option">
        <img src={catalog.flags[id]} alt="" width={24} height={18} />
        <span>{catalog.countries[id]}</span>
        <small title="已保存队列数">
          {counts[id] == null ? "—" : counts[id] + (favorites.countryCounts?.[id] ?? 0)}
        </small>
      </span>
    ) : (
      "选择国家"
    );
  const mode: Mode = selectedMode === "sb" ? "rb" : selectedMode;
  const routeCountry = useRouterState({
    select: (state) => (state.location.search as { country?: string }).country,
  });
  const handledCountry = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      routeCountry &&
      handledCountry.current !== routeCountry &&
      Object.hasOwn(catalog.countries, routeCountry)
    ) {
      handledCountry.current = routeCountry;
      if (routeCountry !== country) chooseCountry(routeCountry);
    }
  }, [routeCountry, catalog.countries, country, chooseCountry]);
  const [filterHost, setFilterHost] = useState<HTMLDivElement | null>(null);
  return (
    <main
      className="lineup-page wt-personal-lineups"
      aria-label="出击队列"
      style={
        {
          "--wt-squadron-top": cardTheme.squadron.topLine,
          "--wt-squadron-owned": cardTheme.squadron.ownedBackground,
        } as CSSProperties
      }
    >
      <div className="lineup-content">
        <h2 className="sr-only">出击队列</h2>
        <LineupNavigation />
        <section className="lineup-toolbar" aria-label="国家与权重模式">
          <label className="calc-field lineup-country-field">
            国家
            <GameSelect
              className="lineup-country-picker"
              menuClassName="lineup-country-menu"
              value={country}
              onValueChange={chooseCountry}
              renderOption={countryLabel}
              renderValue={countryLabel}
            >
              <option value="" disabled>
                选择国家
              </option>
              {Object.entries(catalog.countries).map(([id, name]) => (
                <option key={id} value={id}>
                  {name} ·{" "}
                  {counts[id] == null ? "—" : counts[id] + (favorites.countryCounts?.[id] ?? 0)}{" "}
                  个队列
                </option>
              ))}
            </GameSelect>
          </label>
          <label className="calc-field lineup-mode-field">
            权重模式
            <GameSelect value={mode} onValueChange={(value) => setMode(value as Mode)}>
              {Object.entries(modes)
                .filter(([id]) => id !== "sb")
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name} {id.toUpperCase()}
                  </option>
                ))}
            </GameSelect>
          </label>
          <div className="lineup-toolbar-filters" ref={setFilterHost} />
        </section>
        {!country ? (
          <div className="lineup-empty">
            <h3>先选择一个国家</h3>
            <p>选择国家后查看自己创建和收藏的队列。</p>
          </div>
        ) : !payload || payload.country !== country ? (
          <WarThunderLoading
            compact
            title={`载入${catalog.countries[country]}全部载具资料`}
            progress={progress}
            error={error}
            retry={error ? retry : undefined}
          />
        ) : (
          <CountryLineups
            key={country}
            {...{ catalog, country, payload, mode, defaultBattle }}
            favorites={favorites}
            filterHost={filterHost}
            onSavedCountChange={reportCount}
          />
        )}
      </div>
    </main>
  );
}
function CountryLineups({
  catalog,
  country,
  payload,
  mode,
  defaultBattle,
  onSavedCountChange,
  favorites,
  filterHost,
}: {
  catalog: CatalogIndex;
  country: string;
  payload: CountryPayload;
  mode: Mode;
  defaultBattle: BattleType;
  favorites: ReturnType<typeof useReferences<import("./lineup-community-api").CommunityPost>>;
  filterHost: HTMLDivElement | null;
  onSavedCountChange: (country: string, count: number) => void;
}) {
  const rules = catalog.lineup;
  const [saved, save, storageError] = useStored<Lineup[]>(
    `wt-lineups-v1:${country}`,
    [],
    (v): v is Lineup[] => validLineups(v, rules.maxSlots),
  );
  useEffect(
    () => onSavedCountChange(country, saved.length),
    [country, saved.length, onSavedCountChange],
  );
  const [origin, setOrigin] = useState("all");
  const [listSearch, setListSearch] = useState("");
  const [listBattle, setListBattle] = useState<BattleType | "">("");
  const [listSort, setListSort] = useState<LineupSort>("saved");
  const [selectedId, setSelectedId] = useState(saved[0]?.id || "");
  const [draft, setDraft] = useState<Lineup | null>(null);
  useAppUpdateGuard("队列编辑尚未保存", draft !== null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const selected = draft || saved.find((row) => row.id === selectedId) || saved[0];
  const [activeSlot, setActiveSlot] = useState(0);
  const [search, setSearch] = useState("");
  const moreActions = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      const menu = moreActions.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target))
        menu.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      const menu = moreActions.current;
      if (event.key === "Escape" && menu?.open) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const [category, setCategory] = useState(
    defaultBattle === "air" ? "aviation" : defaultBattle === "ground" ? "ground" : "all",
  );
  const [rank, setRank] = useState("all");
  const [kind, setKind] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [deleting, setDeleting] = useState("");
  const [message, setMessage] = useState("");
  const units = useMemo(() => lineupIndex(payload), [payload]);
  const collected = useMemo(
    () => favorites.items.filter((post) => post.country === country),
    [favorites.items, country],
  );
  const allRows = useMemo(() => [...saved, ...collected.map(lineupReference)], [saved, collected]);
  const entries = useMemo(
    () =>
      savedLineupEntries(
        origin === "all" ? allRows : origin === "own" ? saved : collected.map(lineupReference),
        units,
        rules,
        mode,
      ),
    [allRows, units, rules, mode, origin, saved, collected],
  );
  const visibleLineups = useMemo(
    () =>
      filterSavedLineups(entries, {
        search: listSearch,
        battle: listBattle,
        sort: listSort,
      }),
    [entries, listSearch, listBattle, listSort],
  );
  const listFiltered = Boolean(listSearch || listBattle || origin !== "all");
  function resetListFilters() {
    setOrigin("all");
    setListSearch("");
    setListBattle("");
  }
  const all = [...units.values()];
  const ranks = useMemo(
    () =>
      [...new Set([...units.values()].map((unit) => unit.rank))].sort(
        (a, b) => rankNumber(a) - rankNumber(b),
      ),
    [units],
  );
  const ratings = selected ? lineupRatings(selected, units, rules) : [];
  function update(patch: Partial<Lineup>) {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setMessage("");
  }
  function create(
    slots: (string | null)[] = Array.from({ length: rules.maxSlots }, () => null),
    name?: string,
    type?: BattleType,
    activeAircraft?: string | null,
    configure = true,
  ) {
    const firstAircraft = slots.find((id) => id && units.get(id)?.category === "aviation") || null;
    const lineup: Lineup = {
      id:
        globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: name || `队列 ${saved.length + 1}`,
      slots,
      battleType: type || (slots.some(Boolean) ? inferBattle(slots, units) : defaultBattle),
      activeAircraft: activeAircraft === undefined ? firstAircraft : activeAircraft,
    };
    if (configure) {
      setDraft(lineup);
      setEditingId(null);
    } else {
      if (!save([...saved, lineup])) return false;
      setDraft(null);
      setEditingId(null);
    }
    setSelectedId(lineup.id);
    setCategory(
      lineup.battleType === "air" ? "aviation" : lineup.battleType === "ground" ? "ground" : "all",
    );
    setActiveSlot(0);
    setSearch("");
    setRank("all");
    setKind("all");
    setFiltersOpen(false);
    setDeleting("");
    setMessage("");
    return true;
  }
  function focusHeading() {
    requestAnimationFrame(() => heading.current?.focus());
  }
  function returnToList() {
    setDraft(null);
    setEditingId(null);
    setDeleting("");
    setMessage("");
    focusHeading();
  }
  function edit(row: Lineup) {
    setDraft({ ...row, slots: [...row.slots] });
    setEditingId(row.id);
    setSelectedId(row.id);
    setActiveSlot(0);
    setCategory(
      row.battleType === "air" ? "aviation" : row.battleType === "ground" ? "ground" : "all",
    );
    setSearch("");
    setFiltersOpen(false);
    setMessage("");
    focusHeading();
  }
  function saveDraft() {
    if (!draft || !draft.slots.some(Boolean)) return;
    const next = { ...draft, name: draft.name.trim() || "未命名队列" };
    if (!validLineups([next], rules.maxSlots)) {
      setMessage("队列配置不完整或载具有重复，请检查槽位。");
      return;
    }
    if (
      !save(editingId ? saved.map((row) => (row.id === editingId ? next : row)) : [...saved, next])
    )
      return;
    setSelectedId(next.id);
    returnToList();
  }
  function shareLineup(row: Lineup) {
    setSelectedId(row.id);
    setShareOpen(true);
    setMessage("");
  }
  function place(id: string | null) {
    if (!selected) return;
    const slots = [...selected.slots];
    slots[activeSlot] = id;
    const aircraft = slots.filter((uid) => uid && units.get(uid)?.category === "aviation");
    update({
      slots,
      activeAircraft: aircraft.includes(selected.activeAircraft)
        ? selected.activeAircraft
        : aircraft[0] || null,
    });
    if (id) {
      const next = slots.findIndex((uid, i) => i > activeSlot && !uid);
      if (next >= 0) setActiveSlot(next);
    }
  }
  const needle = search.normalize("NFKC").toLowerCase().replaceAll(" ", "");
  const candidates = all.filter(
    (unit) =>
      (category === "all" || unit.category === category) &&
      (rank === "all" || unit.rank === rank) &&
      (kind === "all" || (kind === "premium" ? unit.premium : lineupVehicleKind(unit) === kind)) &&
      `${unit.name}${unit.nameEn || ""}${unit.id}`
        .normalize("NFKC")
        .toLowerCase()
        .replaceAll(" ", "")
        .includes(needle),
  );
  return (
    <>
      {storageError && (
        <p className="lineup-feedback is-error" role="alert">
          {storageError}
        </p>
      )}
      {shareOpen && selected && (
        <Modal
          className="lineup-import-dialog wt-community-dialog"
          title={`发布队列 · ${selected.name}`}
          subtitle="发布后，收藏此队列的玩家可看到后续发布的更新。"
          close={() => setShareOpen(false)}
        >
          <div className="lineup-share">
            <LineupShareTools
              key={selected.id}
              onPublished={favorites.refresh}
              onTagsChange={(shareTags) =>
                save(saved.map((row) => (row.id === selected.id ? { ...row, shareTags } : row)))
              }
              lineup={selected}
              country={country}
              units={units}
              defaultMode={mode}
            />
          </div>
        </Modal>
      )}
      {deleting && saved.some((row) => row.id === deleting) && (
        <Modal
          className="lineup-import-dialog"
          title="删除队列"
          subtitle={`确定删除“${saved.find((row) => row.id === deleting)?.name || "未命名队列"}”？`}
          close={() => setDeleting("")}
        >
          <div className="lineup-delete">
            <button className="quiet-button" onClick={() => setDeleting("")}>
              保留队列
            </button>
            <button
              className="quiet-button"
              onClick={() => {
                if (!save(saved.filter((row) => row.id !== deleting))) return;
                if (draft?.id === deleting) returnToList();
                setDeleting("");
              }}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
      <div className="lineup-workspace">
        {!draft && (
          <section className="lineup-saved" aria-label="已保存的出击队列">
            <div className="lineup-section-heading lineup-list-heading">
              <h3 ref={heading} tabIndex={-1}>
                我的队列{" "}
                <small>
                  {listFiltered ? `${visibleLineups.length} / ${allRows.length}` : allRows.length}{" "}
                  个 · 收藏 {collected.length}
                </small>
              </h3>
              {allRows.length > 0 && (
                <button
                  className="quiet-button calc-open"
                  onClick={() => {
                    create();
                    focusHeading();
                  }}
                >
                  ＋ 新建队列
                </button>
              )}
            </div>
            {filterHost &&
              allRows.length > 0 &&
              createPortal(
                <div className="lineup-saved-filters" aria-label="筛选我的队列">
                  <label className="calc-field">
                    来源
                    <GameSelect value={origin} onValueChange={setOrigin}>
                      <option value="all">全部</option>
                      <option value="own">自建</option>
                      <option value="favorites">收藏</option>
                    </GameSelect>
                  </label>
                  <label className="calc-field lineup-saved-search">
                    搜索
                    <input
                      type="search"
                      value={listSearch}
                      onChange={(event) => setListSearch(event.target.value)}
                      placeholder="队列名称或载具"
                    />
                  </label>
                  <label className="calc-field">
                    战斗类型
                    <GameSelect
                      value={listBattle}
                      onValueChange={(value) => setListBattle(value as BattleType | "")}
                    >
                      <option value="">全部类型</option>
                      {Object.entries(battleNames).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </GameSelect>
                  </label>

                  <label className="calc-field">
                    排序
                    <GameSelect
                      value={listSort}
                      onValueChange={(value) => setListSort(value as LineupSort)}
                    >
                      <option value="saved">保存顺序</option>
                      <option value="br-asc">权重从低到高</option>
                      <option value="br-desc">权重从高到低</option>
                    </GameSelect>
                  </label>
                  {listFiltered && (
                    <button className="quiet-button lineup-filter-clear" onClick={resetListFilters}>
                      清除筛选
                    </button>
                  )}
                </div>,
                filterHost,
              )}
            {favorites.error && (
              <p role="alert">
                {favorites.error}{" "}
                <button className="quiet-button" onClick={favorites.refresh}>
                  重试
                </button>
              </p>
            )}
            {allRows.length > 0 && visibleLineups.length === 0 && (
              <div className="lineup-saved-empty">
                <h3>没有符合条件的队列</h3>
                <p>试试其他名称或战斗类型。</p>
                <button className="quiet-button" onClick={resetListFilters}>
                  清除筛选
                </button>
              </div>
            )}
            <div className="lineup-saved-list">
              {visibleLineups.map(({ lineup: row }) => {
                const favorite = collected.find((item) => item.id === row.id);
                return (
                  <article className="lineup-saved-row" key={row.id}>
                    <div className="lineup-card-heading">
                      <div className="lineup-card-info">
                        <h3 title={row.name}>
                          {favorite ? "★ 收藏 · " : "自建 · "}
                          {row.name || "未命名队列"}
                        </h3>
                        <p className="calc-note">
                          {battleNames[row.battleType]} · {row.slots.filter(Boolean).length} /{" "}
                          {rules.maxSlots} 辆
                          {!favorite && (
                            <FavoriteCount count={favorites.publishedFavorites?.[row.id]} />
                          )}
                        </p>
                        <LineupSummaryRatings lineup={row} units={units} rules={rules} />
                      </div>

                      {favorite ? (
                        <div className="lineup-card-actions is-favorite">
                          <button
                            className="quiet-button"
                            onClick={() =>
                              create(
                                [...row.slots],
                                row.name.slice(0, 80),
                                row.battleType,
                                row.activeAircraft,
                              )
                            }
                          >
                            另存为我的
                          </button>
                          <button
                            className="quiet-button"
                            disabled={!!favorites.working}
                            onClick={() => void favorites.unstar(row.id)}
                          >
                            取消收藏
                          </button>
                        </div>
                      ) : (
                        <div className="lineup-card-actions">
                          <GameSelect
                            className="lineup-card-mobile-actions"
                            aria-label="队列操作"
                            value=""
                            onValueChange={(action) => {
                              if (action === "share") void shareLineup(row);
                              else if (action === "edit") edit(row);
                              else if (action === "delete") setDeleting(row.id);
                            }}
                          >
                            <option value="">操作</option>
                            <option value="share">发布</option>
                            <option value="edit">编辑队列</option>
                            <option value="delete">删除</option>
                          </GameSelect>
                          <button
                            className="quiet-button lineup-card-share"
                            aria-label={`发布 ${row.name}`}
                            onClick={() => shareLineup(row)}
                          >
                            发布
                          </button>
                          <button
                            className="quiet-button"
                            aria-label={`编辑 ${row.name}`}
                            onClick={() => edit(row)}
                          >
                            编辑队列
                          </button>
                          <button
                            className="quiet-button"
                            aria-label={`删除 ${row.name}`}
                            onClick={() => setDeleting(row.id)}
                          >
                            删除
                          </button>
                        </div>
                      )}
                    </div>
                    <LineupSummary lineup={row} units={units} mode={mode} catalog={catalog} />
                  </article>
                );
              })}
            </div>
            {!allRows.length && (
              <div className="lineup-empty lineup-saved-empty">
                <h3>还没有队列</h3>
                <p>
                  在大厅收藏队列或创建自己的方案，你的{catalog.countries[country]}
                  常用阵容会显示在这里。
                </p>
                <button
                  className="quiet-button calc-open"
                  onClick={() => {
                    create();
                    focusHeading();
                  }}
                >
                  ＋ 新建队列
                </button>
              </div>
            )}
          </section>
        )}
        {draft && selected && (
          <section className="lineup-editor" aria-label="队列配置">
            <div className="lineup-editor-navigation">
              <h3 ref={heading} tabIndex={-1}>
                {editingId ? "编辑队列" : "新建队列"}
              </h3>
              <div className="lineup-saved-actions">
                <button className="quiet-button" onClick={returnToList}>
                  取消，返回列表
                </button>
                <button
                  className="quiet-button calc-open"
                  disabled={!draft.slots.some(Boolean)}
                  onClick={saveDraft}
                >
                  保存队列
                </button>
              </div>
            </div>
            <p className="calc-note">保存后生效，取消不会覆盖已保存的队列。</p>
            <div className="lineup-editor-heading">
              <label className="calc-field">
                队列名称
                <input
                  value={selected.name}
                  maxLength={80}
                  onChange={(e) => update({ name: e.target.value })}
                  onBlur={() => {
                    if (!selected.name.trim()) update({ name: "未命名队列" });
                  }}
                />
              </label>
              <label className="calc-field">
                战斗类型
                <GameSelect
                  value={selected.battleType}
                  onValueChange={(value) => update({ battleType: value as BattleType })}
                >
                  {Object.entries(battleNames).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </GameSelect>
              </label>
              <details ref={moreActions} key={selected.id} className="lineup-editor-more">
                <summary>更多操作</summary>
                <div>
                  <button
                    className="quiet-button"
                    onClick={() =>
                      create(
                        [...selected.slots],
                        `${selected.name.slice(0, 74)} 副本`,
                        selected.battleType,
                        selected.activeAircraft,
                      )
                    }
                  >
                    复制队列
                  </button>
                  <button
                    className="quiet-button"
                    disabled={!editingId}
                    onClick={() => setDeleting(selected.id)}
                  >
                    删除
                  </button>
                </div>
              </details>
            </div>

            <div className="lineup-configure">
              <section className="lineup-roster" aria-label="乘员槽位">
                <div className="lineup-section-heading">
                  <h3>
                    乘员槽位{" "}
                    <small>
                      {selected.slots.filter(Boolean).length} / {rules.maxSlots}
                    </small>
                  </h3>
                </div>
                <p className="calc-note">
                  点击槽位后在下方选车；拖动柄按住即可排序，卡片长按后拖动、短划横向浏览；Alt + ← /
                  → 也可排序。
                  {selected.battleType === "air"
                    ? "RB 只计算标为出击的飞机。"
                    : "权重按所选战斗类型计算。"}
                </p>
                <LineupRoster
                  key={selected.id}
                  slots={selected.slots}
                  units={units}
                  activeSlot={activeSlot}
                  selectSlot={setActiveSlot}
                  battleType={selected.battleType}
                  activeAircraft={selected.activeAircraft}
                  mode={mode}
                  categories={catalog.categories}
                  reorder={(slots, active) => {
                    update({ slots });
                    setActiveSlot(active);
                  }}
                  chooseAircraft={(id) => update({ activeAircraft: id })}
                  clear={(index) => {
                    const slots = [...selected.slots];
                    const id = slots[index];
                    slots[index] = null;
                    update({
                      slots,
                      activeAircraft:
                        selected.activeAircraft === id
                          ? slots.find((uid) => uid && units.get(uid)?.category === "aviation") ||
                            null
                          : selected.activeAircraft,
                    });
                  }}
                />
              </section>
              <LineupRatingsView ratings={ratings} units={units} />

              <section className="lineup-picker" aria-label="载具选择">
                <h3>为槽位 {activeSlot + 1} 选择载具</h3>
                {selected.battleType === "ground" && mode === "rb" && (
                  <p className="calc-note">
                    飞机卡片显示陆战历史权重，与空战历史可能不同；队列取所有可用载具的最高值。
                  </p>
                )}
                <label className="calc-field">
                  当前槽位
                  <GameSelect
                    renderOption={(value) => {
                      const id = selected.slots[Number(value)];
                      const unit = id ? units.get(id) : null;
                      return unit ? (
                        <VehicleTile
                          unit={unit}
                          catalog={catalog}
                          mode={mode}
                          modeRating={lineupCardRating(unit, selected.battleType, mode)}
                        />
                      ) : null;
                    }}
                    value={activeSlot}
                    onValueChange={(value) => setActiveSlot(Number(value))}
                  >
                    {selected.slots.map((id, i) => (
                      <option key={i} value={i}>
                        {i + 1} · {id ? units.get(id)?.name || id : "空槽位"}
                      </option>
                    ))}
                  </GameSelect>
                </label>
                <button
                  className="quiet-button"
                  disabled={!selected.slots[activeSlot]}
                  onClick={() => place(null)}
                >
                  清空当前槽位
                </button>
                <label className="calc-field lineup-picker-search">
                  搜索型号
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="中文、英文或载具 ID"
                  />
                </label>
                <button
                  className="quiet-button lineup-picker-filter-toggle"
                  aria-expanded={filtersOpen}
                  aria-controls="lineup-vehicle-filters"
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <span>筛选载具</span>
                  <small>
                    {category === "all" ? "全部军种" : catalog.categories[category]} ·{" "}
                    {rank === "all" ? "全部等级" : `Rank ${rank}`} ·{" "}
                    {kind === "all" ? "全部类型" : catalog.lineupKinds[kind]}
                  </small>
                  <Chevron className={filtersOpen ? "is-open" : ""} />
                </button>
                <div
                  className="lineup-picker-filter-fields"
                  id="lineup-vehicle-filters"
                  data-expanded={filtersOpen}
                >
                  <label className="calc-field">
                    军种
                    <GameSelect value={category} onValueChange={(value) => setCategory(value)}>
                      <option value="all">全部军种</option>
                      {Object.entries(catalog.categories).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                  <label className="calc-field">
                    等级
                    <GameSelect value={rank} onValueChange={(value) => setRank(value)}>
                      <option value="all">全部 Rank</option>
                      {ranks.map((value) => (
                        <option key={value} value={value}>
                          Rank {value}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                  <label className="calc-field">
                    载具类型
                    <GameSelect value={kind} onValueChange={(value) => setKind(value)}>
                      <option value="all">全部类型</option>
                      {Object.entries(catalog.lineupKinds).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                </div>
                <p className="calc-note">
                  {candidates.length} 辆匹配
                  {candidates.length > 100 ? "，显示前 100 辆，请搜索缩小范围" : ""}
                </p>
                <div className="lineup-candidates">
                  {candidates.slice(0, 100).map((unit) => {
                    const occupied = selected.slots.includes(unit.id);
                    return (
                      <div className="wt-vehicle-option" key={unit.id}>
                        <VehicleTile
                          unit={unit}
                          catalog={catalog}
                          mode={mode}
                          disabled={occupied}
                          onSelect={() => place(unit.id)}
                          modeRating={lineupCardRating(unit, selected.battleType, mode)}
                          showRank={rank === "all"}
                          footerLabel={occupied ? "已配置" : undefined}
                        />
                      </div>
                    );
                  })}
                  {!candidates.length && (
                    <p className="lineup-empty">
                      没有符合条件的载具，试试其他类型、等级、军种或型号。
                    </p>
                  )}
                </div>
              </section>
            </div>
            {message && (
              <p className="lineup-feedback" role="alert">
                {message}
              </p>
            )}
            <LineupRulesNotes rules={rules} />
          </section>
        )}
      </div>
    </>
  );
}
