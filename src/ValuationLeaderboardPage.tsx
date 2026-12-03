import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { GameIcon } from "./components/GameIcon";
import { GameSelect } from "./components/GameSelect";
import { LeaderboardPlace } from "./LeaderboardPlace";
import { RelativeTime } from "./RelativeTime";
import { VehicleTile } from "./VehicleTile";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsCountryId, statsCountryLabel } from "./stats-country";
import { useVehicleCatalog, withVehicleFacts } from "./vehicle-catalog";
import {
  inventoryGroups,
  observeValuationRank,
  readValuationBoard,
  readValuationMembership,
  readValuationPublication,
  valuationBoardAmount,
  valuationBoardAvatar,
  valuationBoardAvatarFrame,
  valuationBoardPreviewTotal,
  type InventoryGroup,
  type ValuationPublication,
} from "./valuation-leaderboard-api";
import {
  valuationBoardPagination,
  valuationPageNumbers,
  valuationPageSize,
  valuationRankChange,
} from "./valuation-leaderboard-navigation";
import "./valuation-leaderboard-page.css";

const boardRoute = "/_workbench/valuation-leaderboard";
const publicationRoute = "/_workbench/valuation-leaderboard_/$publicationId";
const publicationPath = "/valuation-leaderboard/$publicationId";
const inventoryKinds = Object.keys(inventoryGroups) as InventoryGroup[];
const countText = (value: number) => value.toLocaleString("zh-CN");

function useBoardResult<Input, Value>(
  read: (input: Input, signal: AbortSignal) => Promise<Value>,
  input: Input | null,
  revision: number,
) {
  const [result, setResult] = useState<{
    input: Input;
    revision: number;
    value?: Value;
    error?: string;
  }>();
  useEffect(() => {
    if (input === null) return;
    const controller = new AbortController();
    void read(input, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult({ input, revision, value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            input,
            revision,
            error: error instanceof Error ? error.message : "排行榜暂不可用，请重试。",
          });
      },
    );
    return () => controller.abort();
  }, [input, read, revision]);
  return result?.input === input && result.revision === revision ? result : undefined;
}

function readMembership(_accountId: string, signal: AbortSignal) {
  return readValuationMembership(signal);
}

function PodiumAvatar({ publication }: { publication: ValuationPublication }) {
  const source = valuationBoardAvatar(publication);
  const frame = valuationBoardAvatarFrame(publication);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const [failedFrame, setFailedFrame] = useState<string | null>(null);
  const showFrame = !!frame && frame !== failedFrame;
  return (
    <span
      className={`wt-leaderboard-podium-avatar${showFrame ? " is-framed" : ""}`}
      aria-hidden="true"
    >
      <span className="wt-leaderboard-avatar-portrait">
        {source && source !== failedSource ? (
          <img
            className="wt-leaderboard-avatar-image"
            src={source}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedSource(source)}
          />
        ) : (
          <GameIcon name="crew" />
        )}
      </span>
      {showFrame && (
        <img
          className="wt-leaderboard-avatar-frame"
          src={frame}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedFrame(frame)}
        />
      )}
    </span>
  );
}

function InventoryCounts({
  publication,
  showNormal = false,
}: {
  publication: ValuationPublication;
  showNormal?: boolean;
}) {
  return (
    <dl className="wt-leaderboard-counts">
      {showNormal && (
        <div>
          <dt>{t("普通研发")}</dt>
          <dd>{countText(publication.normalCount)}</dd>
        </div>
      )}
      {inventoryKinds.map((kind) => (
        <div key={kind}>
          <dt>{inventoryGroups[kind].replace(t("载具"), "")}</dt>
          <dd>{countText(publication.counts[kind])}</dd>
        </div>
      ))}
    </dl>
  );
}

function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="wt-leaderboard-status" role="alert">
      <span>{error}</span>
      <button className="wt-leaderboard-action" type="button" onClick={retry}>
        {t("重试")}
      </button>
    </div>
  );
}

function BoardPageLink({ page, arrow }: { page: number | null; arrow?: "previous" | "next" }) {
  const label = arrow === "previous" ? "上一页" : arrow === "next" ? "下一页" : `第 ${page} 页`;
  const text = arrow === "previous" ? "←" : arrow === "next" ? "→" : page;
  if (page === null) {
    return (
      <span className="wt-leaderboard-action" aria-disabled="true" aria-hidden="true">
        {text}
      </span>
    );
  }
  return (
    <Link
      className="wt-leaderboard-action"
      to="/valuation-leaderboard"
      search={{ page: page === 1 ? undefined : page }}
      activeOptions={{ exact: true }}
      aria-label={label}
      title={arrow ? label : undefined}
    >
      {text}
    </Link>
  );
}

export function ValuationLeaderboardPage() {
  useLocale();
  const { page } = useSearch({ from: boardRoute });
  const currentPage = page ?? 1;
  const offset = (currentPage - 1) * valuationPageSize;
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((previous) => previous + 1);
  const result = useBoardResult(readValuationBoard, offset, revision);
  const board = result?.value;
  const pagination = board && valuationBoardPagination(board, valuationBoardPreviewTotal);
  const usesPreviewTotal =
    board &&
    board.total === undefined &&
    (board.hasMore || (!board.items.length && board.nextOffset > 0));
  const { session } = useWorkbenchAccount();
  const accountId = session?.user?.id ?? null;
  const membership = useBoardResult(readMembership, accountId, revision);
  const own = membership?.value?.entry;
  const observation = useBoardResult(observeValuationRank, own ?? null, revision)?.value;
  const ownRank = observation?.rank ?? own?.rank;
  const rankChange =
    ownRank === undefined ? 0 : valuationRankChange(ownRank, observation?.previousRank);
  const podium = board?.items.filter(({ rank }) => rank <= 5) ?? [];
  const remaining = board?.items.filter(({ rank }) => rank > 5) ?? [];

  return (
    <section className="wt-leaderboard-page" aria-labelledby="wt-leaderboard-title">
      <Link className="wt-leaderboard-back" to="/stats">
        {t("← 返回战绩查询")}
      </Link>
      <header className="wt-leaderboard-header">
        <div>
          <h1 id="wt-leaderboard-title">{t("估值排行榜")}</h1>
          <p>{t("仅收录玩家主动公开的估值。")}</p>
        </div>
        <button
          className="wt-leaderboard-action"
          type="button"
          disabled={!result}
          onClick={refresh}
        >
          {t("刷新榜单")}
        </button>
      </header>

      <section className="wt-leaderboard-own" aria-label={t("我的排名")}>
        <span>{t("我的排名")}</span>
        {!accountId ? (
          <span>{t("登录后可查看")}</span>
        ) : !membership ? (
          <output>{t("正在读取…")}</output>
        ) : membership.error ? (
          <output>{membership.error}</output>
        ) : own ? (
          <>
            <strong className="wt-leaderboard-own-rank">
              {t("第")}
              {ownRank} {t("名")}
              {rankChange !== 0 && (
                <span
                  className="wt-leaderboard-rank-change"
                  data-direction={rankChange > 0 ? "up" : "down"}
                >
                  <span className="wt-leaderboard-place-label">
                    {rankChange > 0 ? t("上升") : t("下降")} {Math.abs(rankChange)} {t("名")}
                  </span>
                  <span aria-hidden="true">
                    {rankChange > 0 ? "↑" : "↓"}
                    {Math.abs(rankChange)}
                  </span>
                </span>
              )}
            </strong>
            <span>{own.publication.nickname}</span>
            <b>{valuationBoardAmount(own.publication.scoreCents)}</b>
            <Link
              className="wt-leaderboard-back"
              to={publicationPath}
              params={{ publicationId: own.publication.id }}
              search={{ page }}
            >
              {t("查看我的详情")}
              <span aria-hidden="true">→</span>
            </Link>
          </>
        ) : (
          <span>{t("未入榜 · 完成本人估值后可主动加入")}</span>
        )}
      </section>

      {!result && <output className="wt-leaderboard-status">{t("正在读取排行榜…")}</output>}
      {result?.error && <LoadError error={result.error} retry={refresh} />}
      {podium.length > 0 && (
        <section className="wt-leaderboard-front" aria-labelledby="wt-leaderboard-top-title">
          <header className="wt-leaderboard-section-title">
            <h2 id="wt-leaderboard-top-title">{t("榜单前五")}</h2>
          </header>
          <ol className="wt-leaderboard-podium">
            {podium.map(({ rank, publication }) => (
              <li key={publication.id} value={rank} data-rank={rank}>
                <Link
                  to={publicationPath}
                  params={{ publicationId: publication.id }}
                  search={{ page }}
                >
                  <LeaderboardPlace rank={rank} />
                  <PodiumAvatar publication={publication} />
                  <strong className="wt-leaderboard-podium-score">
                    {valuationBoardAmount(publication.scoreCents)}
                  </strong>
                  <strong className="wt-leaderboard-podium-name">{publication.nickname}</strong>
                  <InventoryCounts publication={publication} />
                  <span className="wt-leaderboard-detail-label">
                    {t("查看详情")}
                    <span aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {remaining.length > 0 && (
        <section
          className="wt-leaderboard-standings"
          aria-labelledby="wt-leaderboard-standings-title"
        >
          <header className="wt-leaderboard-section-title">
            <h2 id="wt-leaderboard-standings-title">{t("后续排名")}</h2>
            <span>
              {t("第")}
              {remaining[0].rank}–{remaining.at(-1)?.rank} {t("名")}
            </span>
          </header>
          <ol className="wt-leaderboard-rows" start={remaining[0].rank}>
            {remaining.map(({ rank, publication }) => (
              <li key={publication.id} value={rank}>
                <Link
                  to={publicationPath}
                  params={{ publicationId: publication.id }}
                  search={{ page }}
                >
                  <span className="wt-leaderboard-row-rank">
                    <span className="wt-leaderboard-place-label">
                      {t("第")}
                      {rank} {t("名")}
                    </span>
                    <span aria-hidden="true">{String(rank).padStart(2, "0")}</span>
                  </span>
                  <div className="wt-leaderboard-row-player">
                    <strong>{publication.nickname}</strong>
                    <InventoryCounts publication={publication} showNormal />
                  </div>
                  <span className="wt-leaderboard-row-score">
                    <strong>{valuationBoardAmount(publication.scoreCents)}</strong>
                  </span>
                  <span className="wt-leaderboard-detail-label">
                    <span className="wt-leaderboard-row-detail-text">{t("查看详情")}</span>
                    <span aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {board && !board.items.length && (
        <p className="wt-leaderboard-status">
          {page
            ? t("这一页暂无排行记录。")
            : t("暂无公开估值。完成本人账号估值后，可主动加入排行榜。")}
        </p>
      )}
      {pagination && (
        <nav className="wt-leaderboard-pagination is-numbered" aria-label={t("估值排行榜分页")}>
          {pagination.totalPlayers !== null && (
            <span title={usesPreviewTotal ? t("预览发布时的入榜人数") : undefined}>
              {t("共")}
              <strong>{countText(pagination.totalPlayers)}</strong> {t("人")}
            </span>
          )}
          {pagination.pageCount > 0 && (
            <div className="wt-leaderboard-page-links">
              <BoardPageLink
                page={currentPage > 1 ? Math.min(currentPage - 1, pagination.pageCount) : null}
                arrow="previous"
              />
              {valuationPageNumbers(currentPage, pagination.pageCount).map((pageNumber) =>
                typeof pageNumber === "string" ? (
                  <span key={pageNumber} className="wt-leaderboard-page-gap" aria-hidden="true">
                    …
                  </span>
                ) : pageNumber === currentPage ? (
                  <span key={pageNumber} className="wt-leaderboard-action" aria-current="page">
                    <span className="wt-leaderboard-place-label">{t("当前页：")}</span>
                    {pageNumber}
                  </span>
                ) : (
                  <BoardPageLink key={pageNumber} page={pageNumber} />
                ),
              )}
              <BoardPageLink
                page={currentPage < pagination.pageCount ? currentPage + 1 : null}
                arrow="next"
              />
            </div>
          )}
        </nav>
      )}
    </section>
  );
}

const vehiclePageSize = 24;
const publicationCountryLabel = (id: string) =>
  id === "unknown" ? "未知国家" : statsCountryLabel(id);

function PublicationInventory({ value }: { value: ValuationPublication }) {
  const [group, setGroup] = useState("all");
  const [country, setCountry] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const vehicles = value.vehicles ?? [];
  const countries = [...new Set(vehicles.map((unit) => statsCountryId(unit.country)))];
  const query = search.trim().toLowerCase();
  const searchFacts = useVehicleCatalog(query ? (country === "all" ? countries : [country]) : []);
  const filtered = vehicles.filter(
    (unit) =>
      (group === "all" || group === unit.group) &&
      (country === "all" || statsCountryId(unit.country) === country) &&
      (!query ||
        [unit.id, unit.name, searchFacts.get(unit.id)?.name].some((name) =>
          name?.toLowerCase().includes(query),
        )),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / vehiclePageSize));
  const currentPage = Math.min(page, pages);
  const visibleVehicles = filtered.slice(
    (currentPage - 1) * vehiclePageSize,
    currentPage * vehiclePageSize,
  );
  const facts = useVehicleCatalog(
    query ? [] : visibleVehicles.map((unit) => statsCountryId(unit.country)),
  );
  return (
    <>
      <section className="wt-leaderboard-publication-summary" aria-label={t("估值概览")}>
        <div className="wt-leaderboard-publication-score">
          <span>{t("估值")}</span>
          <strong>{valuationBoardAmount(value.scoreCents)}</strong>
          <p>
            {t("计算于")}
            <RelativeTime value={value.calculatedAt} />
          </p>
        </div>
        <dl>
          <div>
            <dt>{t("普通研发")}</dt>
            <dd>{countText(value.normalCount)}</dd>
          </div>
          {inventoryKinds.map((kind) => (
            <div key={kind}>
              <dt>{inventoryGroups[kind]}</dt>
              <dd>{countText(value.counts[kind])}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="wt-leaderboard-garage" aria-labelledby="wt-leaderboard-garage-title">
        <header className="wt-leaderboard-section-title">
          <h2 id="wt-leaderboard-garage-title">{t("公开载具")}</h2>
          <output aria-live="polite">
            {countText(filtered.length)} / {countText(vehicles.length)} {t("辆")}
          </output>
        </header>
        <p className="wt-leaderboard-vehicle-note">
          {t("载具清单为入榜时快照，卡片参数和报价以当前资料为准。")}
        </p>
        <div className="wt-leaderboard-filters">
          <GameSelect
            aria-label={t("载具分类")}
            value={group}
            onValueChange={(next) => {
              setGroup(next);
              setPage(1);
            }}
          >
            <option value="all">{t("全部分类")}</option>
            {inventoryKinds.map((kind) => (
              <option key={kind} value={kind}>
                {inventoryGroups[kind]}（{value.counts[kind]}）
              </option>
            ))}
          </GameSelect>
          <GameSelect
            aria-label={t("载具国家")}
            value={country}
            onValueChange={(next) => {
              setCountry(next);
              setPage(1);
            }}
          >
            <option value="all">{t("全部国家")}</option>
            {countries.map((id) => (
              <option key={id} value={id}>
                {publicationCountryLabel(id)}
              </option>
            ))}
          </GameSelect>
          <input
            type="search"
            aria-label={t("搜索载具")}
            placeholder={t("搜索载具名称或编号")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </div>
        {filtered.length ? (
          <ul className="wt-leaderboard-vehicles">
            {visibleVehicles.map((unit) => {
              const vehicle = withVehicleFacts(unit, facts);
              const nation = statsCountryId(vehicle.country);
              return (
                <li key={unit.id}>
                  <VehicleTile
                    unit={vehicle}
                    country={nation}
                    countryLabel={publicationCountryLabel(nation)}
                    footerLabel={inventoryGroups[unit.group]}
                    owned
                    href={`https://wiki.warthunder.com/unit/${encodeURIComponent(unit.id)}`}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="wt-leaderboard-status">
            {vehicles.length ? t("暂无符合条件的载具。") : t("暂无公开载具。")}
          </p>
        )}
        {pages > 1 && (
          <nav className="wt-leaderboard-pagination" aria-label={t("公开载具分页")}>
            <button
              type="button"
              className="wt-leaderboard-action"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              {t("上一页")}
            </button>
            <span>
              {currentPage} / {pages}
            </span>
            <button
              type="button"
              className="wt-leaderboard-action"
              disabled={currentPage === pages}
              onClick={() => setPage(currentPage + 1)}
            >
              {t("下一页")}
            </button>
          </nav>
        )}
      </section>
    </>
  );
}

export function ValuationPublicationPage() {
  useLocale();
  const { publicationId } = useParams({ from: publicationRoute });
  const { page } = useSearch({ from: publicationRoute });
  const [revision, setRevision] = useState(0);
  const result = useBoardResult(readValuationPublication, publicationId, revision);
  const value = result?.value;
  return (
    <section className="wt-leaderboard-page" aria-labelledby="wt-leaderboard-publication-title">
      <Link className="wt-leaderboard-back" to="/valuation-leaderboard" search={{ page }}>
        {t("← 返回排行榜")}
      </Link>
      <header className="wt-leaderboard-header">
        <div>
          <p>{t("估值排行详情")}</p>
          <h1 id="wt-leaderboard-publication-title">{value?.nickname ?? t("玩家公开估值")}</h1>
        </div>
      </header>
      {!result && <output className="wt-leaderboard-status">{t("正在读取公开估值…")}</output>}
      {result?.error && (
        <LoadError error={result.error} retry={() => setRevision((previous) => previous + 1)} />
      )}
      {value && <PublicationInventory key={value.id} value={value} />}
    </section>
  );
}
