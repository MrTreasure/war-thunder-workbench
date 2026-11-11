import { vehicleName } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { localize, t } from "./i18n/core";
/* Interactive SVG map owns arrow-key pan and Home reset; native HTML has no map widget. */
/* oxlint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
import { canUseTestFeatures } from "./application-access";
import { GameSelect } from "./components/GameSelect";
import { MapLayerMenu } from "./components/MapLayerMenu";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GroundThumbnail, GroundSvgImage, rotateAsset } from "./map-assets";
import { MapEditor, editorIconAssets } from "./MapEditor";
import type { MapEditorHandle } from "./MapEditor";
import type { EditorContext, MapProject } from "./map-editor-model";
import { renderMapPng } from "./map-editor-export";
import { mapView } from "./map-editor-model";
import { CONTOUR_IMAGE_TRANSFORM, referenceGrid } from "./ground-map-projection";
import { displayMapMarks } from "./ground-map-marks";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { routeIdentity } from "./map-data-api";
import type { GroundAtlas, GroundMap, MapSnapshot, MapRoute } from "./map-data-api";
import { useMapCatalog, useMapRouteCoverage, useMapRoute } from "./map-data-store";
import { availableRouteLayouts, routesForContext, selectedMapRoute } from "./map-route-selection";
import {
  relatedMapGuides,
  featuredMapGuides,
  mapGuideSourceLabel,
  mapRouteSourceTitle,
} from "./map-related-guides";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { Route } from "./routes/_workbench.maps";
import { Route as DetailRoute } from "./routes/_workbench.maps_.$mapId";

function MapDataStatus({ error, retry }: { error: string; retry: () => void }) {
  useLocale();

  return (
    <output className="ground-source-note">
      {localize(error || t("正在读取地图资料…"))} <button onClick={retry}>{t("重试")}</button>
    </output>
  );
}
function RouteText({ markdown }: { markdown: string }) {
  return (
    <div className="ground-route-text">
      {markdown
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((block, index) => {
          const content = block.trim();
          if (content.startsWith("### ")) return <h5 key={index}>{content.slice(4)}</h5>;
          if (content.startsWith("## ")) return <h4 key={index}>{content.slice(3)}</h4>;
          if (content.startsWith("# ")) return <h4 key={index}>{content.slice(2)}</h4>;
          if (content.startsWith("|")) {
            const rows = content.split("\n").map((line) =>
              line
                .trim()
                .replace(/^\||\|$/g, "")
                .split("|"),
            );
            const headings = rows[0];
            return (
              <div className="ground-route-table" key={index}>
                <table>
                  <thead>
                    <tr>
                      {headings.map((heading, i) => (
                        <th key={i}>{heading.trim()}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(2).map((cells, row) => (
                      <tr key={row}>
                        {cells.map((cell, i) => (
                          <td key={i}>{cell.trim()}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          return <p key={index}>{content.replace(/^[-*] /gm, "• ")}</p>;
        })}
    </div>
  );
}
function routeEvidenceLabel(route: MapRoute) {
  return route.evidenceStatus === "observed-friendly-route-with-inferred-enemy-branches"
    ? t("己方走法有来源演示；敌方分支含地形推演")
    : route.evidenceStatus || t("依据待核对");
}
function routeSpawnLabel(route: MapRoute) {
  if (route.spawnSide?.startsWith("blue")) return t("原作者蓝方出生侧");
  if (route.spawnSide?.startsWith("red")) return t("原作者红方出生侧");
  return route.spawnSide || t("队伍 {0} 出生侧", [route.team]);
}
export function MapAtlas() {
  useLocale();

  const data = useMapCatalog();
  if (!data.snapshot)
    return (
      <main className="ground-page">
        <h1>{t("陆战地图")}</h1>
        <MapDataStatus error={data.error} retry={data.retry} />
      </main>
    );
  return (
    <>
      {localize(
        data.error && (
          <MapDataStatus
            error={t("更新失败，保留已载入版本：{0}", [data.error])}
            retry={data.retry}
          />
        ),
      )}
      <MapAtlasContent snapshot={data.snapshot} />
    </>
  );
}
function hasRoute(atlas: GroundAtlas, routes: MapRoute[], mapId: string, layoutId: string) {
  const identity = routeIdentity(atlas, mapId, layoutId);
  return routes.some(
    (r) =>
      (r.mapId === mapId && r.layoutId === layoutId) ||
      (r.mapId === identity.mapId && r.layoutId === identity.layoutId),
  );
}
const normalize = (s: string) =>
  s.normalize("NFKC").toLowerCase().replaceAll("日曜", "日耀").replaceAll("马奇诺", "马其诺");
function MapAtlasContent({ snapshot }: { snapshot: MapSnapshot }) {
  const locale = useLocale();

  const atlas = snapshot.atlas;
  const { session } = useWorkbenchAccount();
  const hasTestAccess = canUseTestFeatures(session);
  const coverage = useMapRouteCoverage(snapshot.releaseId, hasTestAccess);
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/maps" });
  const routeQuery = search.q || "";
  const [query, setQuery] = useState(routeQuery);
  const [composing, setComposing] = useState(false);
  const pendingQuery = useRef<string | null>(null);
  const onlyGuides = !!search.hasGuides;
  useEffect(() => {
    // Acknowledging our own navigation must not replace newer input with an older value.
    if (pendingQuery.current === routeQuery) {
      pendingQuery.current = null;
      return;
    }
    pendingQuery.current = null;
    setQuery(routeQuery);
  }, [routeQuery]);
  useEffect(() => {
    // Keep IME composition local; routing during it can commit the unfinished pinyin.
    if (composing || query === routeQuery || pendingQuery.current !== null) return;
    const timer = window.setTimeout(() => {
      pendingQuery.current = query;
      void navigate({
        search: (previous: typeof search) => ({ ...previous, q: query || undefined }),
        replace: true,
        resetScroll: false,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, routeQuery, composing, navigate]);
  const setOnlyGuides = (value: boolean) =>
    void navigate({
      search: (previous: typeof search) => ({ ...previous, hasGuides: value || undefined }),
      replace: true,
      resetScroll: false,
    });
  const selected = atlas.maps.find(
    (m) => m.id === search.map || m.legacyGuideIds.includes(search.map || ""),
  );
  const cards = atlas.maps
    .flatMap((map) =>
      map.thumbnails.map((thumb) => ({
        map,
        thumb,
        guides: relatedMapGuides(atlas, map.id, coverage.routes),
        featured: featuredMapGuides(atlas, map.id, coverage.featuredGuides),
      })),
    )
    .filter(
      ({ map, thumb, guides, featured }) =>
        normalize(
          [
            map.name,
            vehicleName(map),
            map.english,
            map.id,
            thumb.name,
            vehicleName(thumb),
            ...guides.map((g) => g.title),
            ...featured.map((g) => g.title),
          ].join(" "),
        ).includes(normalize(query)) &&
        (!onlyGuides ||
          guides.length ||
          featured.length ||
          (hasTestAccess && hasRoute(atlas, coverage.routes, map.id, thumb.layoutId))),
    );
  if (selected)
    return (
      <Navigate
        to="/maps/$mapId"
        params={{ mapId: selected.id }}
        search={{ side: search.side, q: search.q, hasGuides: search.hasGuides }}
        replace
      />
    );
  return (
    <main className="ground-page" aria-label={t("陆战地图")}>
      <header className="ground-heading">
        <div>
          <h1>{t("陆战地图")}</h1>
          {localize(
            locale !== "zh-CN" && (
              <p className="wt-source-language-note">{t("攻略链接与参考图保留原文。")}</p>
            ),
          )}
          <p>{t("从地图读懂战场，选择布局查看地形与点位。")}</p>
        </div>
        <div className="ground-count">
          <strong>{localize(atlas.maps.length)}</strong> {t("张地图")}
          {localize(" ")}
          <span>
            {localize(" ")}/ {localize(atlas.maps.reduce((n, m) => n + m.layouts.length, 0))}{" "}
            {t("种任务布局")}
          </span>
        </div>
      </header>
      <div className="ground-searchbar">
        <label>
          <span className="sr-only">{t("搜索地图")}</span>
          <input
            type="search"
            placeholder={t("搜索地图名称、英文名或攻略")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(e) => {
              setQuery(e.currentTarget.value);
              setComposing(false);
            }}
          />
        </label>
        <button aria-pressed={onlyGuides} onClick={() => setOnlyGuides(!onlyGuides)}>
          {t("仅看有关联攻略")}
        </button>
        <span>
          {localize(cards.length)} {t("个三点占领布局")}
        </span>
      </div>
      {coverage.status === "error" && (
        <MapDataStatus error={coverage.error} retry={coverage.retry} />
      )}
      <section className="ground-gallery" aria-label={t("地图列表")}>
        {cards.map(({ map, thumb, guides, featured }) => (
          <Link
            className="ground-card"
            key={thumb.layoutId}
            to="/maps/$mapId"
            params={{ mapId: map.id }}
            search={{ side: thumb.layoutId, q: query || undefined, hasGuides: search.hasGuides }}
          >
            <div className="ground-card-image">
              <GroundThumbnail
                asset={thumb.image}
                alt={t("{0} {1} 点位缩略图", [map.name, thumb.name])}
                width={thumb.width}
                height={thumb.height}
                loading="lazy"
                decoding="async"
              />
              {featured.length > 0 ? (
                <span className="ground-guide-badge">
                  {t("精品攻略")} {featured.length}
                </span>
              ) : hasTestAccess && hasRoute(atlas, coverage.routes, map.id, thumb.layoutId) ? (
                <span className="ground-guide-badge">{t("推荐走线")}</span>
              ) : guides.length > 0 ? (
                <span className="ground-guide-badge">
                  {t("攻略")} {guides.length}
                </span>
              ) : null}
            </div>
            <div className="ground-card-caption">
              <strong>{map.name}</strong>
              <span>{thumb.name}</span>
              <small>
                {localize(map.layouts.length)} {t("种任务布局")}
                <b aria-hidden="true">→</b>
              </small>
            </div>
          </Link>
        ))}
      </section>
      {localize(
        !cards.length && (
          <div className="ground-empty">
            <h2>{t("没有找到这张地图")}</h2>
            <p>{t("试试地图简称或英文名称。")}</p>
            <button
              onClick={() => {
                setQuery("");
                setOnlyGuides(false);
              }}
            >
              {t("显示全部地图")}
            </button>
          </div>
        ),
      )}
      <p className="ground-source-note">
        {t(
          "列表展示导出资料中的三点占领布局；详情可切换全部已收录任务。点位为简报参考位置，关联攻略请结合原帖的地图版本阅读。",
        )}
      </p>
    </main>
  );
}
export function GroundMapPage() {
  useLocale();

  const data = useMapCatalog();
  if (!data.snapshot)
    return (
      <main className="ground-page">
        <h1>{t("陆战地图")}</h1>
        <MapDataStatus error={data.error} retry={data.retry} />
      </main>
    );
  return (
    <>
      {localize(
        data.error && (
          <MapDataStatus
            error={t("更新失败，保留已载入版本：{0}", [data.error])}
            retry={data.retry}
          />
        ),
      )}
      <GroundMapContent snapshot={data.snapshot} />
    </>
  );
}
function GroundMapContent({ snapshot }: { snapshot: MapSnapshot }) {
  useLocale();

  const atlas = snapshot.atlas;
  const { mapId } = DetailRoute.useParams();
  const search = DetailRoute.useSearch();
  const navigate = useNavigate({ from: "/maps/$mapId" });
  const map = atlas.maps.find((m) => m.id === mapId);
  const back = (
    <Link className="ground-back" to="/maps" search={{ q: search.q, hasGuides: search.hasGuides }}>
      {t("← 地图列表")}
    </Link>
  );
  if (!map)
    return (
      <main className="ground-page">
        <header className="ground-heading">
          <h1>{t("地图未找到")}</h1>
          {localize(back)}
        </header>
        <p>{t("这张地图尚未收录，请返回列表选择。")}</p>
      </main>
    );
  return (
    <main
      className="ground-page ground-detail-page"
      aria-label={localize(`${localize(vehicleName(map))}地图详情`)}
    >
      <GroundDetail
        key={map.id}
        atlas={atlas}
        releaseId={snapshot.releaseId}
        back={back}
        map={map}
        layoutId={search.side}
        team={search.team || 1}
        chooseTeam={(team) =>
          void navigate({
            params: { mapId },
            search: { ...search, team: team === 2 ? 2 : undefined },
            replace: true,
            resetScroll: false,
          })
        }
        openProject={(project) =>
          void navigate({
            params: { mapId: project.mapId },
            search: { ...search, side: project.layoutId, team: project.team === 2 ? 2 : undefined },
            resetScroll: true,
          })
        }
        choose={(side) =>
          void navigate({
            params: { mapId },
            search: { ...search, side },
            replace: true,
            resetScroll: false,
          })
        }
      />
    </main>
  );
}
function GroundDetail({
  atlas,
  releaseId,
  back,
  map,
  layoutId,
  team,
  chooseTeam,
  openProject,
  choose,
}: {
  atlas: GroundAtlas;
  releaseId: string;
  back: ReactNode;
  map: GroundMap;
  layoutId?: string;
  team: 1 | 2;
  chooseTeam: (team: 1 | 2) => void;
  openProject: (project: MapProject) => void;
  choose: (id: string) => void;
}) {
  useLocale();

  const { session } = useWorkbenchAccount();
  const hasTestAccess = canUseTestFeatures(session);
  const layout = map.layouts.find((l) => l.id === layoutId) || map.layouts[0];
  const marks = displayMapMarks(layout.marks);
  const routeContext = routeIdentity(atlas, map.id, layout.id);
  const [contours, setContours] = useState(false),
    [points, setPoints] = useState(true),
    [grid, setGrid] = useState(false),
    [cropped, setCropped] = useState(true);
  const [recommendations, setRecommendations] = useState(true);
  const [routeChoice, setRouteChoice] = useState({ context: "", id: "" });
  const [routeState, setRouteState] = useState({ id: "", status: "loading" });
  const [routeRetry, setRouteRetry] = useState(0);
  const routeContextKey = `${releaseId}:${map.id}:${layout.id}:${team}`;
  const coverage = useMapRouteCoverage(releaseId, hasTestAccess);
  const guideLayouts = availableRouteLayouts(atlas, map, coverage.routes, team);
  const guides = relatedMapGuides(atlas, map.id, coverage.routes);
  const featured = featuredMapGuides(atlas, map.id, coverage.featuredGuides);
  const routeOptions = routesForContext(coverage.routes, map.id, layout.id, team, routeContext);
  const selectedRoute = selectedMapRoute(
    routeOptions,
    routeChoice.context === routeContextKey ? routeChoice.id : "",
  );
  const sourceOptions = [...new Map(routeOptions.map((item) => [item.sourceUrl, item])).values()];
  const sourceRoutes = routeOptions.filter((item) => item.sourceUrl === selectedRoute?.sourceUrl);
  const routeData = useMapRoute(
    releaseId,
    selectedRoute?.id || "",
    hasTestAccess && recommendations,
    routeRetry,
  );
  const route = hasTestAccess ? routeData.route : undefined;
  const routeKey = `${route?.url || "none"}:${routeRetry}`;
  const routeStatus =
    coverage.status === "loading" || coverage.status === "error"
      ? coverage.status
      : routeData.status === "loaded"
        ? routeState.id === routeKey
          ? routeState.status
          : "loading"
        : routeData.status;
  const [zoom, setZoom] = useState(1),
    [offset, setOffset] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false),
    [loaded, setLoaded] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const [sourceChoice, setSourceChoice] = useState(0);
  const [contourLoaded, setContourLoaded] = useState(false);
  const alternateSource = () => {
    setSourceChoice((v) => (v + 1) % 3);
    setLoaded(false);
    setContourLoaded(false);
    setFailed(false);
    setRetryVersion((v) => v + 1);
  };
  const clipId = useId();
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const [aspect, setAspect] = useState(1);
  useEffect(() => {
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setAspect(rect.width / rect.height);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [svg]);
  const [editorHost, setEditorHost] = useState<SVGGElement | null>(null);
  const [editing, setEditing] = useState(false);
  const editorRef = useRef<MapEditorHandle>(null);
  const startPan = (e: { pointerId: number; clientX: number; clientY: number }) => {
    svg?.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: x - originX, oy: y - originY };
  };
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const reset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };
  const crop = cropped && layout.crop ? layout.crop : [0, 0, 1, 1];
  const { x, y, w, h, originX, originY } = mapView(crop, zoom, offset, aspect);
  const mapFrame = {
    x: crop[0] * 1000,
    y: crop[1] * 1000,
    w: (crop[2] - crop[0]) * 1000,
    h: (crop[3] - crop[1]) * 1000,
  };
  const markerScale = mapFrame.w / zoom;
  const gridLines = [];
  if (grid && map.bounds && map.grid) {
    const lines = referenceGrid(map.bounds, map.grid.default_reference);
    for (const { position, label } of lines.vertical)
      gridLines.push(
        <g key={`x${label}`}>
          <path d={`M${position} 0V1000`} />
          <text x={position + 3} y={mapFrame.y + 18 / zoom}>
            {localize(label)}
          </text>
        </g>,
      );
    for (const { position, label } of lines.horizontal)
      gridLines.push(
        <g key={`z${label}`}>
          <path d={`M0 ${position}H1000`} />
          <text x={mapFrame.x + 4 / zoom} y={position + 15 / zoom}>
            {localize(label)}
          </text>
        </g>,
      );
  }
  const mapControls = (
    <div className="ground-controls">
      <label>
        <span>{t("布局")}</span>
        <GameSelect
          aria-label={t("任务布局")}
          value={layout.id}
          onValueChange={(value) => {
            reset();
            editorRef.current?.finish();
            choose(value);
          }}
        >
          {localize(
            map.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {localize(
                  vehicleName(map.thumbnails.find((t) => t.layoutId === l.id)) || vehicleName(l),
                )}
                {localize(
                  map.layouts.filter((v) => vehicleName(v) === vehicleName(l)).length > 1 &&
                    !map.thumbnails.some((t) => t.layoutId === l.id)
                    ? t(" · 布局 {0}", [
                        localize(
                          map.layouts
                            .filter((v) => vehicleName(v) === vehicleName(l))
                            .findIndex((v) => v.id === l.id) + 1,
                        ),
                      ])
                    : "",
                )}
              </option>
            )),
          )}
        </GameSelect>
      </label>
      <label>
        <span>{t("己方")}</span>
        <GameSelect
          aria-label={t("己方出生侧")}
          value={team}
          onValueChange={(value) => {
            editorRef.current?.finish();
            chooseTeam(Number(value) as 1 | 2);
          }}
        >
          <option value={1}>{t("队伍 1")}</option>
          <option value={2}>{t("队伍 2")}</option>
        </GameSelect>
      </label>
      <div className="ground-layer-toggles">
        {hasTestAccess &&
          coverage.status === "loaded" &&
          routeOptions.length === 0 &&
          guideLayouts.length > 0 && (
            <button
              onClick={() => {
                editorRef.current?.finish();
                reset();
                choose(guideLayouts[0].id);
              }}
            >
              {t("当前布局暂无走线，查看已收录布局：{0}", [localize(guideLayouts[0].name)])}
            </button>
          )}
        {hasTestAccess && routeOptions.length > 0 && (
          <label className="ground-guide-choice">
            <span>{t("攻略方案")}</span>
            <GameSelect
              aria-label={t("推荐走线攻略方案")}
              value={selectedRoute?.sourceUrl || ""}
              title={selectedRoute ? mapRouteSourceTitle(selectedRoute) : ""}
              menuClassName="ground-guide-options"
              onValueChange={(sourceUrl) => {
                const item = routeOptions.find((item) => item.sourceUrl === sourceUrl);
                if (item) setRouteChoice({ context: routeContextKey, id: item.id });
              }}
            >
              {sourceOptions.map((item) => (
                <option key={item.sourceUrl} value={item.sourceUrl}>
                  {mapRouteSourceTitle(item)}
                </option>
              ))}
            </GameSelect>
          </label>
        )}
        {hasTestAccess && sourceRoutes.length > 1 && (
          <label className="ground-route-choice">
            <span>{t("走法")}</span>
            <GameSelect
              aria-label={t("同一攻略的不同走法")}
              value={selectedRoute?.id || ""}
              onValueChange={(id) => setRouteChoice({ context: routeContextKey, id })}
            >
              {sourceRoutes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title.split(/[：:]/)[0].replace(`${map.name} · `, "")}
                </option>
              ))}
            </GameSelect>
          </label>
        )}
        {hasTestAccess && (
          <button
            aria-pressed={recommendations && !!route}
            aria-busy={recommendations && routeStatus === "loading"}
            title={
              recommendations && routeStatus === "error"
                ? coverage.error || routeData.error || t("推荐走线加载失败，点击重试")
                : recommendations && routeStatus === "loading"
                  ? t("正在读取推荐走线")
                  : routeStatus === "empty" && recommendations
                    ? t("当前布局与出生侧暂无匹配的推荐走线")
                    : t("显示或隐藏推荐走线")
            }
            onClick={() => {
              if (recommendations && routeStatus === "error") {
                if (coverage.status === "error") coverage.retry();
                else setRouteRetry((v) => v + 1);
              } else setRecommendations((v) => !v);
            }}
          >
            {routeStatus === "loading" && recommendations
              ? t("读取走线…")
              : recommendations && routeStatus === "error"
                ? t("走线重试")
                : routeStatus === "empty" && recommendations
                  ? t("暂无走线")
                  : t("推荐走线")}
          </button>
        )}
        <MapLayerMenu
          label={t("图层")}
          layers={[
            {
              label: t("等高线"),
              checked: contours,
              toggle: () => {
                reset();
                setContours(!contours);
              },
            },
            {
              label: t("点位"),
              checked: points,
              toggle: () => {
                reset();
                setPoints(!points);
              },
            },
            {
              label: t("参考网格"),
              checked: grid,
              toggle: () => {
                reset();
                setGrid(!grid);
              },
            },
            {
              label: t("布局范围"),
              checked: cropped,
              toggle: () => {
                reset();
                setCropped(!cropped);
              },
            },
          ].filter(
            (layer) =>
              (layer.label !== "等高线" || !!map.contourImage) &&
              (layer.label !== "参考网格" || !!map.grid) &&
              (layer.label !== "点位" || marks.length > 0),
          )}
        />
      </div>
    </div>
  );
  return (
    <section className="ground-detail" data-editing={editing} aria-label={t("地图与任务布局")}>
      <div className="ground-detail-body">
        <div className="ground-workspace" data-editing={editing}>
          <div className="ground-detail-toolbar">
            <div className="ground-map-identity">
              {localize(back)}
              <h1>
                {localize(vehicleName(map))}
                <small>{localize(map.english)}</small>
              </h1>
            </div>
            {localize(mapControls)}
            <button
              className="ground-edit-toggle"
              aria-pressed={editing}
              onClick={() => {
                if (editing) editorRef.current?.finish();
                setEditing((v) => !v);
              }}
            >
              {localize(editing ? t("完成编辑") : t("编辑走线"))}
            </button>
            {!hasTestAccess && (
              <output>{t("推荐走线仅向测试员及管理员开放，请登录有测试权限的账号。")}</output>
            )}
            <a
              className="ground-original"
              href={map.base.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("原图 ↗")}
            </a>
          </div>
          <div className="ground-stage" data-zoomed={zoom > 1} data-editing={editing}>
            <svg
              ref={setSvg}
              role="application"
              tabIndex={0}
              onKeyDown={(e) => {
                if (editing) return;
                const delta = 40 / zoom;
                if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
                  e.preventDefault();
                  setOffset((o) => ({
                    x: o.x + (e.key === "ArrowLeft" ? -delta : e.key === "ArrowRight" ? delta : 0),
                    y: o.y + (e.key === "ArrowUp" ? -delta : e.key === "ArrowDown" ? delta : 0),
                  }));
                }
                if (e.key === "Home") {
                  e.preventDefault();
                  reset();
                }
              }}
              viewBox={`${x} ${y} ${w} ${h}`}
              aria-label={localize(
                `${localize(vehicleName(map))} ${localize(vehicleName(layout))}，可拖动查看，使用下方按钮缩放`,
              )}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                startPan(e);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                const rect = svg!.getBoundingClientRect();
                const scale = Math.min(rect.width / w, rect.height / h);
                setOffset({
                  x: d.ox - (e.clientX - d.x) / scale,
                  y: d.oy - (e.clientY - d.y) / scale,
                });
              }}
              onPointerUp={() => {
                drag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x={mapFrame.x} y={mapFrame.y} width={mapFrame.w} height={mapFrame.h} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                <GroundSvgImage
                  key={`base-${retryVersion}`}
                  asset={rotateAsset(map.base, sourceChoice)}
                  x={0}
                  y={0}
                  width={1000}
                  height={1000}
                  preserveAspectRatio="none"
                  onLoad={() => setLoaded(true)}
                  onFailure={() => setFailed(true)}
                />
                {localize(
                  contours && map.contourImage && (
                    <GroundSvgImage
                      key={`contours-${retryVersion}`}
                      asset={rotateAsset(map.contourImage, sourceChoice)}
                      x={0}
                      y={0}
                      width={1000}
                      height={1000}
                      preserveAspectRatio="none"
                      transform={CONTOUR_IMAGE_TRANSFORM}
                      opacity={0.8}
                      onLoad={() => setContourLoaded(true)}
                      onFailure={() => setFailed(true)}
                    />
                  ),
                )}
              </g>
              {/* Guide annotations remain outside the mission terrain crop. */}
              {localize(
                route && (
                  <g
                    className="ground-recommended-layer"
                    visibility={recommendations ? "visible" : "hidden"}
                    aria-hidden={!recommendations}
                    pointerEvents="none"
                    aria-label={t("推荐走线图层")}
                  >
                    <image
                      key={routeKey}
                      href={route.url}
                      width={route.width}
                      height={route.height}
                      transform={`matrix(${route.matrix.join(" ")})`}
                      preserveAspectRatio="none"
                      onLoad={() => setRouteState({ id: routeKey, status: "loaded" })}
                      onError={() => setRouteState({ id: routeKey, status: "error" })}
                    />
                  </g>
                ),
              )}
              <g clipPath={`url(#${clipId})`}>
                {localize(
                  grid && (
                    <g
                      className="ground-grid-lines"
                      style={{ fontSize: 16 / zoom, strokeWidth: 1 / zoom }}
                    >
                      {localize(gridLines)}
                    </g>
                  ),
                )}
                {localize(
                  points &&
                    marks.map((mark, i) => {
                      const size = markerScale * (mark.kind === "spawn" ? 0.047 : 0.029);
                      const key =
                        mark.kind === "spawn"
                          ? mark.team === team
                            ? "spawn_ally"
                            : "spawn_enemy"
                          : `capture_${mark.label.toLowerCase()}`;
                      const icon = atlas.icons[key as keyof typeof atlas.icons];
                      return icon ? (
                        <GroundSvgImage
                          key={`${i}-${retryVersion}`}
                          asset={rotateAsset(icon, sourceChoice)}
                          onFailure={() => setFailed(true)}
                          x={mark.x * 1000 - size / 2}
                          y={mark.y * 1000 - size / 2}
                          width={size}
                          height={size}
                        >
                          <title>
                            {localize(mark.label)}
                            {localize(mark.team ? t(" · 队伍 {0}", [mark.team]) : "")}
                          </title>
                        </GroundSvgImage>
                      ) : (
                        <text
                          key={i}
                          x={mark.x * 1000}
                          y={mark.y * 1000}
                          fill="#efede5"
                          textAnchor="middle"
                          fontSize={size}
                        >
                          {localize(mark.label)}
                        </text>
                      );
                    }),
                )}
              </g>
              <g ref={setEditorHost} />
            </svg>
            {localize(
              (!loaded || (contours && map.contourImage && !contourLoaded)) && !failed && (
                <p className="ground-map-status">
                  {localize(loaded ? t("正在加载地形图层…") : t("正在加载高清地图…"))}
                  <button onClick={alternateSource}>{t("尝试备用线路")}</button>
                </p>
              ),
            )}
            {localize(
              failed && (
                <p className="ground-map-status" role="alert">
                  {t("图层暂时无法加载。")}
                  <button
                    onClick={() => {
                      setFailed(false);
                      setLoaded(false);
                      setRetryVersion((v) => v + 1);
                    }}
                  >
                    {t("重试加载")}
                  </button>
                  <a href={map.base.url} target="_blank" rel="noopener noreferrer">
                    {t("打开原图 ↗")}
                  </a>
                </p>
              ),
            )}
            <MapEditor
              drawingView={{ x, y, w, h, crop, contours, grid, points }}
              key={`${map.id}:${layout.id}:${team}`}
              ref={editorRef}
              active={editing}
              close={() => {
                setEditing(false);
                requestAnimationFrame(() =>
                  document.querySelector<HTMLButtonElement>(".ground-edit-toggle")?.focus(),
                );
              }}
              mapControls={mapControls}
              context={{ mapId: map.id, layoutId: layout.id, team }}
              mapName={map.name}
              svg={svg}
              host={editorHost}
              viewWidth={w}
              view={{ x, y, w, h }}
              pan={startPan}
              knownContext={(c: EditorContext) =>
                atlas.maps.some(
                  (m) => m.id === c.mapId && m.layouts.some((l) => l.id === c.layoutId),
                )
              }
              openProject={openProject}
              describeContext={(c) => {
                const m = atlas.maps.find((v) => v.id === c.mapId);
                const l = m?.layouts.find((v) => v.id === c.layoutId);
                return t("{0} · {1} · 队伍 {2}", [
                  m?.name || "地图",
                  l?.name || "任务布局",
                  c.team,
                ]);
              }}
              exportImage={(items, resolution, signal, progress) =>
                renderMapPng(
                  {
                    recommendation:
                      recommendations && route
                        ? {
                            asset: { url: route.url },
                            width: route.width,
                            height: route.height,
                            matrix: route.matrix,
                          }
                        : undefined,
                    base: rotateAsset(map.base, sourceChoice),
                    contourImage: map.contourImage
                      ? rotateAsset(map.contourImage, sourceChoice)
                      : null,
                    view: { x, y, w, h },
                    mapFrame,
                    markerScale,
                    contours,
                    points,
                    grid,
                    team,
                    zoom,
                    bounds: map.bounds,
                    reference: map.grid?.default_reference ?? null,
                    marks,
                    builtinIcons: atlas.icons,
                    editorIcons: editorIconAssets,
                  },
                  items,
                  resolution,
                  signal,
                  progress,
                )
              }
            />
            <div className="ground-zoom">
              <button
                aria-label={t("缩小地图")}
                disabled={zoom <= 1}
                onClick={() => setZoom((z) => Math.max(1, z / 1.5))}
              >
                −
              </button>
              <span>{localize(Math.round(zoom * 100))}%</span>
              <button
                aria-label={t("放大地图")}
                disabled={zoom >= 8}
                onClick={() => setZoom((z) => Math.min(8, z * 1.5))}
              >
                ＋
              </button>
              <button onClick={reset}>{t("复位")}</button>
            </div>
          </div>
        </div>
        <div className="ground-map-meta">
          <span>
            <i className="ground-ally" />{" "}
            {map.coordinateSpace === "image" ? t("原图上方出生点") : t("己方出生点")}
          </span>
          <span>
            <i className="ground-enemy" />{" "}
            {map.coordinateSpace === "image" ? t("原图下方出生点") : t("敌方出生点")}
          </span>
          <span>{t("◇ 占领点")}</span>
          {map.contours && <span>{t("等高距 5 m · 主等高距 25 m")}</span>}
        </div>
        {map.contours ? (
          <details className="ground-notes">
            <summary>{t("地形与坐标说明")}</summary>
            <p>
              {t("地形高度")}
              {localize(
                map.contours?.height_range_m.map((n) => n.toFixed(1)).join(" ~ ") ?? t("未知"),
              )}
              {localize(" ")}
              {t(
                "m，为世界坐标 Y，并非已校准海拔。等高线仅表示地形，不包含建筑、桥梁或通行性判断。点位为任务简报参考位置，并非精确出生范围。",
              )}
            </p>
            <p>
              {t(
                "参考网格使用地图文件中的间距，字母自上向下、数字自左向右；未与实际对局校准，切换布局不会重置编号。原始地形采样间距",
              )}
              {localize(" ")}
              {localize(map.contours?.native_sample_m ?? t("未知"))} m。
            </p>
          </details>
        ) : (
          <p className="ground-notes">
            {t("原图出生点颜色固定；所选走线仍以绿线表示己方。原图未提供比例尺与等高线。")}
          </p>
        )}
        {hasTestAccess && selectedRoute && (
          <section className="ground-route-guide" aria-label={t("所选推荐走线文字攻略")}>
            <h3>{selectedRoute.title}</h3>
            <p className="ground-route-source">
              {routeSpawnLabel(selectedRoute)} · {layout.name}
              {selectedRoute.sourceVersion ? ` · ${selectedRoute.sourceVersion}` : ""}
              {!selectedRoute.sourceVersion && selectedRoute.guideVersion
                ? t(" · 攻略版本 {0}", [selectedRoute.guideVersion])
                : ""}
              {selectedRoute.sourceDate ? t(" · 来源 {0}", [selectedRoute.sourceDate]) : ""}
            </p>
            {selectedRoute.evidenceStatus && <p>{routeEvidenceLabel(selectedRoute)}</p>}
            {selectedRoute.sourceSummary && <p>{selectedRoute.sourceSummary}</p>}
            {selectedRoute.tacticsMarkdown ? (
              <RouteText markdown={selectedRoute.tacticsMarkdown} />
            ) : (
              <p>{t("这条走线暂未附带文字说明，请对照来源查看。")}</p>
            )}
          </section>
        )}
        {hasTestAccess && featured.length > 0 && (
          <section className="ground-related" aria-label={t("精品攻略")}>
            <h3>
              {t("精品攻略")} <span>{featured.length}</span>
            </h3>
            <p>{t("按地图收录的原作者视频；具体布局、出生侧及版本请对照视频。")}</p>
            <div>
              {featured.map((guide) => (
                <a key={guide.id} href={guide.source} target="_blank" rel="noopener noreferrer">
                  <span>{guide.title}</span>
                  <small>
                    {guide.author}
                    {guide.edition ? ` · ${guide.edition}` : ""} · {t("B站")} ↗
                  </small>
                </a>
              ))}
            </div>
          </section>
        )}
        <section className="ground-related">
          <h3>
            {t("关联攻略")} <span>{guides.length}</span>
          </h3>
          {guides.length ? (
            <>
              <p>{t("同一地图的不同布局、季节及更新版本可能有差异，以原帖为准。")}</p>
              <div>
                {guides.map((g) => (
                  <a key={g.source} href={g.source} target="_blank" rel="noopener noreferrer">
                    <span>{g.title}</span>
                    <small>
                      {g.edition} · {t(mapGuideSourceLabel(g.source))} · {t("原帖 ↗")}
                    </small>
                  </a>
                ))}
              </div>
            </>
          ) : (
            <p>{t("暂未收录这张地图的关联攻略。")}</p>
          )}
        </section>
      </div>
    </section>
  );
}
