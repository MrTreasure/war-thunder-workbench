import { localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useAppUpdateGuard } from "./app-update-react";
import { createPortal } from "react-dom";
import { useLineupCounts } from "./use-lineup-counts";
import { filterSavedLineups, savedLineupEntries } from "./lineup-list";
import type { LineupSort } from "./lineup-list";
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
  decodeLineup,
  encodeLineup,
  inferBattle,
  lineupIndex,
  lineupVehicleKind,
  lineupRatings,
  shareCountry,
  validLineups,
} from "./lineups";
import type { BattleType, Lineup } from "./lineups";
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
  useLocale();
  const { counts, reportCount } = useLineupCounts(catalog.countries, catalog.lineup.maxSlots);
  const countryLabel = (id: string) =>
    catalog.countries[id] ? (
      <span className="lineup-country-option">
        <img src={catalog.flags[id]} alt="" width={24} height={18} />
        <span>{catalog.countries[id]}</span>
        <small title={t("已保存队列数")}>{counts[id] ?? "—"}</small>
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
  const [importText, setImportText] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (importOpen) importInput.current?.focus();
  }, [importOpen]);
  const [pending, setPending] = useState<{ country: string; code: string } | null>(null);
  const [importError, setImportError] = useState("");
  return (
    <main
      className="lineup-page wt-personal-lineups"
      aria-label={t("出击队列")}
      style={
        {
          "--wt-squadron-top": cardTheme.squadron.topLine,
          "--wt-squadron-owned": cardTheme.squadron.ownedBackground,
        } as CSSProperties
      }
    >
      <div className="lineup-content">
        <h2 className="sr-only">{t("出击队列")}</h2>
        <LineupNavigation />
        <section className="lineup-toolbar" aria-label={t("国家与权重模式")}>
          <label className="calc-field lineup-country-field">
            {t("国家")}
            <GameSelect
              className="lineup-country-picker"
              menuClassName="lineup-country-menu"
              value={country}
              onValueChange={chooseCountry}
              renderOption={(option) => countryLabel(option.value)}
              renderValue={countryLabel}
            >
              <option value="" disabled>
                {t("选择国家")}
              </option>
              {Object.entries(catalog.countries).map(([id, name]) => (
                <option key={id} value={id}>
                  {localize(name)} · {counts[id] ?? "—"} {t("个队列")}
                </option>
              ))}
            </GameSelect>
          </label>
          <label className="calc-field lineup-mode-field">
            {t("权重模式")}
            <GameSelect value={mode} onValueChange={(value) => setMode(value as Mode)}>
              {Object.entries(modes)
                .filter(([id]) => id !== "sb")
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {localize(name)} {id.toUpperCase()}
                  </option>
                ))}
            </GameSelect>
          </label>
          <div className="lineup-toolbar-filters" ref={setFilterHost} />
          <button
            className="quiet-button lineup-import-action"
            onClick={() => {
              setImportError("");
              setPending(null);
              setImportOpen(true);
            }}
          >
            {t("导入队列")}
          </button>
        </section>
        {importOpen && (
          <Modal
            className="lineup-import-dialog"
            title={t("导入出击队列")}
            subtitle="支持紧凑分享码和 24 位旧码，区分大小写。预览后可保存为新队列。"
            close={() => setImportOpen(false)}
          >
            <form
              className="lineup-import"
              onSubmit={(event) => {
                event.preventDefault();
                try {
                  const target = shareCountry(importText, catalog.lineup);
                  setPending({ country: target, code: importText.trim() });
                  setImportError("");
                  setImportOpen(false);
                  if (target !== country) chooseCountry(target);
                } catch (cause) {
                  setImportError(cause instanceof Error ? cause.message : "分享码读取失败。");
                  setPending(null);
                }
              }}
            >
              <label className="calc-field">
                {t("导入分享码（区分大小写）")}
                <input
                  ref={importInput}
                  autoComplete="off"
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    setImportError("");
                  }}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t("粘贴完整分享码")}
                  aria-invalid={Boolean(importError)}
                  aria-describedby={importError ? "lineup-import-error" : undefined}
                />
              </label>
              <button type="submit" className="quiet-button" disabled={!importText.trim()}>
                {t("预览导入")}
              </button>
            </form>
            {importError && (
              <p className="lineup-feedback is-error" role="alert" id="lineup-import-error">
                {localize(importError)}
              </p>
            )}
          </Modal>
        )}
        {pending && (!payload || payload.country !== pending.country) && (
          <Modal
            className="lineup-import-dialog"
            title={t("导入出击队列")}
            subtitle={`读取${catalog.countries[pending.country]}资料后预览`}
            close={() => setPending(null)}
          >
            <WarThunderLoading
              compact
              title={t("载入队列资料")}
              progress={progress}
              error={error}
              retry={error ? retry : undefined}
            />
          </Modal>
        )}
        {!country ? (
          <div className="lineup-empty">
            <h3>{t("先选择一个国家")}</h3>
            <p>{t("也可以点击“导入队列”，使用分享码自动选择国家。")}</p>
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
            imported={pending?.country === country ? pending.code : null}
            dismissImport={() => setPending(null)}
            filterHost={filterHost}
            onSavedCountChange={reportCount}
            editImport={() => {
              setPending(null);
              setImportError("");
              setImportOpen(true);
            }}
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
  imported,
  dismissImport,
  editImport,
  defaultBattle,
  onSavedCountChange,
  filterHost,
}: {
  catalog: CatalogIndex;
  country: string;
  payload: CountryPayload;
  mode: Mode;
  defaultBattle: BattleType;
  imported: string | null;
  filterHost: HTMLDivElement | null;
  onSavedCountChange: (country: string, count: number) => void;
  dismissImport: () => void;
  editImport: () => void;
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
  const [copying, setCopying] = useState(false);
  const shareCode = useRef<HTMLElement>(null);
  const units = useMemo(() => lineupIndex(payload), [payload]);
  const entries = useMemo(
    () => savedLineupEntries(saved, units, rules, mode),
    [saved, units, rules, mode],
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
  const listFiltered = Boolean(listSearch || listBattle);
  function resetListFilters() {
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
  const preview = useMemo(() => {
    if (!imported) return null;
    try {
      const slots = decodeLineup(imported, country, payload.lineupCodes, rules);
      const unavailable = slots.filter((id) => id && !units.has(id));
      if (unavailable.length)
        return {
          error: `当前资料没有 ${unavailable.join("、")}，请更新资料后再导入。`,
          slots: null,
        };
      return { slots, error: "" };
    } catch (cause) {
      return {
        slots: null,
        error: cause instanceof Error ? cause.message : "导入失败，请检查分享码。",
      };
    }
  }, [imported, country, payload.lineupCodes, rules, units]);
  const share = useMemo(() => {
    if (!selected) return { code: "", error: "" };
    try {
      return { code: encodeLineup(country, selected.slots, payload.lineupCodes, rules), error: "" };
    } catch (cause) {
      return { code: "", error: cause instanceof Error ? cause.message : "无法导出分享码。" };
    }
  }, [selected, country, payload.lineupCodes, rules]);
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
  async function copyCode(code: string) {
    if (!code) return;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(code);
      setMessage("分享码已复制。");
    } catch {
      if (shareCode.current) {
        const range = document.createRange();
        range.selectNodeContents(shareCode.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setMessage("浏览器未允许复制，请选中分享码手动复制。");
    } finally {
      setCopying(false);
    }
  }
  function shareLineup(row: Lineup) {
    setSelectedId(row.id);
    setShareOpen(true);
    setMessage("");
    try {
      void copyCode(encodeLineup(country, row.slots, payload.lineupCodes, rules));
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "无法导出分享码。");
    }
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
          {localize(storageError)}
        </p>
      )}
      {preview && (
        <Modal
          className="lineup-import-dialog"
          title={`导入预览 · ${catalog.countries[country]}`}
          subtitle="核对载具与空位，保存后会新增一个队列。"
          close={dismissImport}
        >
          <div className="lineup-import-preview">
            {preview.error ? (
              <div>
                <p role="alert" className="lineup-feedback is-error">
                  {localize(preview.error)}
                </p>
                <button className="quiet-button" onClick={editImport}>
                  {t("修改分享码")}
                </button>
              </div>
            ) : (
              <>
                <ol className="lineup-import-slots">
                  {preview.slots!.map((id, i) => (
                    <li key={i}>
                      <span>{i + 1}</span>
                      {id ? units.get(id)?.name || id : t("空位")}
                    </li>
                  ))}
                </ol>
                <p className="calc-note">
                  {t("分享码只包含国家和槽位顺序。导入后可修改名称、战斗类型及空战 RB 出击飞机。")}
                </p>
                <button
                  className="quiet-button calc-open"
                  onClick={() => {
                    const created = create(
                      preview.slots!,
                      `导入队列 ${saved.length + 1}`,
                      undefined,
                      undefined,
                      false,
                    );
                    if (created !== false) dismissImport();
                  }}
                >
                  {t("保存为新队列")}
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
      {shareOpen && selected && (
        <Modal
          className="lineup-import-dialog wt-community-dialog"
          title={`分享队列 · ${selected.name}`}
          subtitle="紧凑分享码区分大小写；导入时还原原有槽位与顺序。"
          close={() => setShareOpen(false)}
        >
          <div className="lineup-share">
            <div className="lineup-share-row">
              <code ref={shareCode} aria-label={t("当前队列分享码")}>
                {localize(share.code)}
              </code>
              <button
                className="quiet-button calc-open"
                disabled={!share.code || copying}
                onClick={() => void copyCode(share.code)}
              >
                {copying ? t("正在复制…") : t("复制分享码")}
              </button>
            </div>
            <p className="lineup-feedback" role={share.error ? "alert" : "status"}>
              {share.error || message}
            </p>
            <p className="calc-note">
              {t("分享码只包含国家和载具槽位，不包含队列名称、战斗类型和空战 RB 出击选择。")}
            </p>
            <LineupShareTools
              key={selected.id}
              onTagsChange={(shareTags) =>
                save(saved.map((row) => (row.id === selected.id ? { ...row, shareTags } : row)))
              }
              lineup={selected}
              code={localize(share.code)}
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
          title={t("删除队列")}
          subtitle={`确定删除“${saved.find((row) => row.id === deleting)?.name || t("未命名队列")}”？`}
          close={() => setDeleting("")}
        >
          <div className="lineup-delete">
            <button className="quiet-button" onClick={() => setDeleting("")}>
              {t("保留队列")}
            </button>
            <button
              className="quiet-button"
              onClick={() => {
                if (!save(saved.filter((row) => row.id !== deleting))) return;
                if (draft?.id === deleting) returnToList();
                setDeleting("");
              }}
            >
              {t("确认删除")}
            </button>
          </div>
        </Modal>
      )}
      <div className="lineup-workspace">
        {!draft && (
          <section className="lineup-saved" aria-label={t("已保存的出击队列")}>
            <div className="lineup-section-heading lineup-list-heading">
              <h3 ref={heading} tabIndex={-1}>
                {t("我的队列")}{" "}
                <small>
                  {listFiltered ? `${visibleLineups.length} / ${saved.length}` : saved.length}{" "}
                  {t("个")}
                </small>
              </h3>
              {saved.length > 0 && (
                <button
                  className="quiet-button calc-open"
                  onClick={() => {
                    create();
                    focusHeading();
                  }}
                >
                  {t("＋ 新建队列")}
                </button>
              )}
            </div>
            {filterHost &&
              saved.length > 0 &&
              createPortal(
                <div className="lineup-saved-filters" aria-label={t("筛选我的队列")}>
                  <label className="calc-field lineup-saved-search">
                    {t("搜索")}
                    <input
                      type="search"
                      value={listSearch}
                      onChange={(event) => setListSearch(event.target.value)}
                      placeholder={t("队列名称或载具")}
                    />
                  </label>
                  <label className="calc-field">
                    {t("战斗类型")}
                    <GameSelect
                      value={listBattle}
                      onValueChange={(value) => setListBattle(value as BattleType | "")}
                    >
                      <option value="">{t("全部类型")}</option>
                      {Object.entries(battleNames).map(([id, name]) => (
                        <option key={id} value={id}>
                          {localize(name)}
                        </option>
                      ))}
                    </GameSelect>
                  </label>

                  <label className="calc-field">
                    {t("排序")}
                    <GameSelect
                      value={listSort}
                      onValueChange={(value) => setListSort(value as LineupSort)}
                    >
                      <option value="saved">{t("保存顺序")}</option>
                      <option value="br-asc">{t("权重从低到高")}</option>
                      <option value="br-desc">{t("权重从高到低")}</option>
                    </GameSelect>
                  </label>
                  {listFiltered && (
                    <button className="quiet-button lineup-filter-clear" onClick={resetListFilters}>
                      {t("清除筛选")}
                    </button>
                  )}
                </div>,
                filterHost,
              )}
            {saved.length > 0 && visibleLineups.length === 0 && (
              <div className="lineup-saved-empty">
                <h3>{t("没有符合条件的队列")}</h3>
                <p>{t("试试其他名称或战斗类型。")}</p>
                <button className="quiet-button" onClick={resetListFilters}>
                  {t("清除筛选")}
                </button>
              </div>
            )}
            <div className="lineup-saved-list">
              {visibleLineups.map(({ lineup: row }) => (
                <article className="lineup-saved-row" key={row.id}>
                  <div className="lineup-card-heading">
                    <div className="lineup-card-info">
                      <h3 title={localize(row.name)}>{row.name || t("未命名队列")}</h3>
                      <p className="calc-note">
                        {battleNames[row.battleType]} · {localize(row.slots.filter(Boolean).length)}{" "}
                        / {localize(rules.maxSlots)} {t("辆")}
                      </p>
                      <LineupSummaryRatings lineup={row} units={units} rules={rules} />
                    </div>

                    <div className="lineup-card-actions">
                      <GameSelect
                        className="lineup-card-mobile-actions"
                        aria-label={t("队列操作")}
                        value=""
                        onValueChange={(action) => {
                          if (action === "share") void shareLineup(row);
                          else if (action === "edit") edit(row);
                          else if (action === "delete") setDeleting(row.id);
                        }}
                      >
                        <option value="">{t("操作")}</option>
                        <option value="share" disabled={copying}>
                          {t("分享")}
                        </option>
                        <option value="edit">{t("编辑队列")}</option>
                        <option value="delete">{t("删除")}</option>
                      </GameSelect>
                      <button
                        className="quiet-button lineup-card-share"
                        aria-label={`分享 ${row.name}`}
                        disabled={copying}
                        onClick={() => shareLineup(row)}
                      >
                        {t("分享")}
                      </button>
                      <button
                        className="quiet-button"
                        aria-label={`编辑 ${row.name}`}
                        onClick={() => edit(row)}
                      >
                        {t("编辑队列")}
                      </button>
                      <button
                        className="quiet-button"
                        aria-label={`删除 ${row.name}`}
                        onClick={() => setDeleting(row.id)}
                      >
                        {t("删除")}
                      </button>
                    </div>
                  </div>
                  <LineupSummary lineup={row} units={units} mode={mode} catalog={catalog} />
                </article>
              ))}
            </div>
            {!saved.length && (
              <div className="lineup-empty lineup-saved-empty">
                <h3>{t("还没有保存的队列")}</h3>
                <p>
                  {t("选择载具并保存，你的")}
                  {catalog.countries[country]}
                  {t("常用阵容会显示在这里。")}
                </p>
                <button
                  className="quiet-button calc-open"
                  onClick={() => {
                    create();
                    focusHeading();
                  }}
                >
                  {t("＋ 新建队列")}
                </button>
              </div>
            )}
          </section>
        )}
        {draft && selected && (
          <section className="lineup-editor" aria-label={t("队列配置")}>
            <div className="lineup-editor-navigation">
              <h3 ref={heading} tabIndex={-1}>
                {editingId ? t("编辑队列") : t("新建队列")}
              </h3>
              <div className="lineup-saved-actions">
                <button className="quiet-button" onClick={returnToList}>
                  {t("取消，返回列表")}
                </button>
                <button
                  className="quiet-button calc-open"
                  disabled={!draft.slots.some(Boolean)}
                  onClick={saveDraft}
                >
                  {t("保存队列")}
                </button>
              </div>
            </div>
            <p className="calc-note">{t("保存后生效，取消不会覆盖已保存的队列。")}</p>
            <div className="lineup-editor-heading">
              <label className="calc-field">
                {t("队列名称")}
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
                {t("战斗类型")}
                <GameSelect
                  value={selected.battleType}
                  onValueChange={(value) => update({ battleType: value as BattleType })}
                >
                  {Object.entries(battleNames).map(([id, label]) => (
                    <option key={id} value={id}>
                      {localize(label)}
                    </option>
                  ))}
                </GameSelect>
              </label>
              <details ref={moreActions} key={selected.id} className="lineup-editor-more">
                <summary>{t("更多操作")}</summary>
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
                    {t("复制队列")}
                  </button>
                  <button
                    className="quiet-button"
                    disabled={!editingId}
                    onClick={() => setDeleting(selected.id)}
                  >
                    {t("删除")}
                  </button>
                </div>
              </details>
            </div>

            <div className="lineup-configure">
              <section className="lineup-roster" aria-label={t("乘员槽位")}>
                <div className="lineup-section-heading">
                  <h3>
                    {t("乘员槽位")}{" "}
                    <small>
                      {localize(selected.slots.filter(Boolean).length)} / {localize(rules.maxSlots)}
                    </small>
                  </h3>
                </div>
                <p className="calc-note">
                  {t(
                    "点击槽位后在下方选车；拖动柄按住即可排序，卡片长按后拖动、短划横向浏览；Alt + ← / → 也可排序。",
                  )}
                  {selected.battleType === "air"
                    ? t("RB 只计算标为出击的飞机。")
                    : t("权重按所选战斗类型计算。")}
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

              <section className="lineup-picker" aria-label={t("载具选择")}>
                <h3>
                  {t("为槽位")}
                  {activeSlot + 1} {t("选择载具")}
                </h3>
                {selected.battleType === "ground" && mode === "rb" && (
                  <p className="calc-note">
                    {t(
                      "飞机卡片显示陆战历史权重，与空战历史可能不同；队列取所有可用载具的最高值。",
                    )}
                  </p>
                )}
                <label className="calc-field">
                  {t("当前槽位")}
                  <GameSelect
                    renderOption={({ value }) => {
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
                        {i + 1} · {id ? units.get(id)?.name || id : t("空槽位")}
                      </option>
                    ))}
                  </GameSelect>
                </label>
                <button
                  className="quiet-button"
                  disabled={!selected.slots[activeSlot]}
                  onClick={() => place(null)}
                >
                  {t("清空当前槽位")}
                </button>
                <label className="calc-field lineup-picker-search">
                  {t("搜索型号")}
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("中文、英文或载具 ID")}
                  />
                </label>
                <button
                  className="quiet-button lineup-picker-filter-toggle"
                  aria-expanded={filtersOpen}
                  aria-controls="lineup-vehicle-filters"
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <span>{t("筛选载具")}</span>
                  <small>
                    {category === "all" ? t("全部军种") : catalog.categories[category]} ·{" "}
                    {rank === "all" ? t("全部等级") : `Rank ${rank}`} ·{" "}
                    {kind === "all" ? t("全部类型") : catalog.lineupKinds[kind]}
                  </small>
                  <Chevron className={filtersOpen ? "is-open" : ""} />
                </button>
                <div
                  className="lineup-picker-filter-fields"
                  id="lineup-vehicle-filters"
                  data-expanded={filtersOpen}
                >
                  <label className="calc-field">
                    {t("军种")}
                    <GameSelect value={category} onValueChange={(value) => setCategory(value)}>
                      <option value="all">{t("全部军种")}</option>
                      {Object.entries(catalog.categories).map(([id, label]) => (
                        <option key={id} value={id}>
                          {localize(label)}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                  <label className="calc-field">
                    {t("等级")}
                    <GameSelect value={rank} onValueChange={(value) => setRank(value)}>
                      <option value="all">{t("全部 Rank")}</option>
                      {ranks.map((value) => (
                        <option key={value} value={value}>
                          Rank {localize(value)}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                  <label className="calc-field">
                    {t("载具类型")}
                    <GameSelect value={kind} onValueChange={(value) => setKind(value)}>
                      <option value="all">{t("全部类型")}</option>
                      {Object.entries(catalog.lineupKinds).map(([id, label]) => (
                        <option key={id} value={id}>
                          {localize(label)}
                        </option>
                      ))}
                    </GameSelect>
                  </label>
                </div>
                <p className="calc-note">
                  {localize(candidates.length)} {t("辆匹配")}
                  {candidates.length > 100 ? t("，显示前 100 辆，请搜索缩小范围") : ""}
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
                          footerLabel={occupied ? t("已配置") : undefined}
                        />
                      </div>
                    );
                  })}
                  {!candidates.length && (
                    <p className="lineup-empty">
                      {t("没有符合条件的载具，试试其他类型、等级、军种或型号。")}
                    </p>
                  )}
                </div>
              </section>
            </div>
            <section className="lineup-share" aria-label={t("分享码导出")}>
              <div className="lineup-section-heading">
                <h3>
                  {t("分享码")}
                  <small>{t("区分大小写")}</small>
                </h3>
              </div>
              <div className="lineup-share-row">
                <code ref={shareCode} aria-label={t("当前队列分享码")}>
                  {localize(share.code)}
                </code>
                <button
                  className="quiet-button calc-open"
                  disabled={!share.code || copying}
                  onClick={() => void copyCode(share.code)}
                >
                  {copying ? t("正在复制…") : t("复制分享码")}
                </button>
              </div>
              <p className="calc-note">
                {t(
                  "尾部空槽不写入分享码，导入时会还原所有槽位。分享码不包含队列名称、战斗类型和 RB 出击选择。",
                )}
              </p>
              <p
                className={`lineup-feedback ${share.error ? "is-error" : ""}`}
                role={share.error ? "alert" : "status"}
              >
                {share.error || message}
              </p>
            </section>
            <LineupRulesNotes rules={rules} />
          </section>
        )}
      </div>
    </>
  );
}
