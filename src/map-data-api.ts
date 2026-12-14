import type bundledAtlas from "../data/ground-maps.json";
import heatmapCatalog from "../data/map-heatmaps.json";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import settings from "./config/player-stats.json";
import { statsHeaders } from "./player-stats-api";
import { validMapRoute } from "./map-route-validation";
import { isMapGuideSourceURL } from "./map-route-sources";
import { relatedMapGuides } from "./map-related-guides";
import { isRegisteredMapPreview } from "./map-preview-location";

export type MapGuideSource = { title: string; source: string; edition: string; author?: string };
export type FeaturedMapGuide = MapGuideSource & { id: string; mapId: string; author: string };
export type MapGuideIndex = { routes: MapRoute[]; featuredGuides: FeaturedMapGuide[] };
type BundledGroundMap = (typeof bundledAtlas)["maps"][number];
type MapLayout = Omit<BundledGroundMap["layouts"][number], "marks"> & {
  marks: (Omit<BundledGroundMap["layouts"][number]["marks"][number], "world"> & {
    world: number[] | null;
    bakedIntoBase?: boolean;
  })[];
};
export type GroundMap = Omit<
  BundledGroundMap,
  "bounds" | "grid" | "contours" | "contourImage" | "layouts" | "coordinateSpace"
> & {
  guideSources?: MapGuideSource[];
  layouts: MapLayout[];
} & (
    | {
        coordinateSpace?: "world";
        bounds: number[][];
        grid: NonNullable<BundledGroundMap["grid"]>;
        contours: NonNullable<BundledGroundMap["contours"]>;
        contourImage: NonNullable<BundledGroundMap["contourImage"]>;
      }
    | { coordinateSpace: "image"; bounds: null; grid: null; contours: null; contourImage: null }
  );
export type GroundAtlas = Omit<typeof bundledAtlas, "maps"> & { maps: GroundMap[] };
export type MapSnapshot = { releaseId: string; atlas: GroundAtlas };
export type MapRoute = {
  id: string;
  routeId?: string;
  mapId: string;
  layoutId: string;
  team: number;
  title: string;
  label: string;
  sourceTitle?: string;
  sourceUrl: string;
  sourceDate: string;
  width: number;
  height: number;
  matrix: number[];
  pointError: number;
  svg: { path: string; sha256: string; bytes: number };
  guideVersion?: number;
  tacticsMarkdown?: string;
  sourceSummary?: string;
  sourceData?: Record<string, unknown>;
  spawnSide?: string;
  sourceVersion?: string;
  evidenceStatus?: string;
  sourceTimes?: number[];
  side?: string | number;
};
// Maps use the deployed versioned endpoint independently of the vehicle catalog channel.
export const mapAPIBase = `${settings.apiBaseUrl}/map-data-preview`;
/** Explicit draft review is confined to the independent Render preview. */
export function getMapReviewRelease(): string | null {
  if (typeof window === "undefined" || isRegisteredMapPreview()) return null;
  const { hostname, pathname, search } = window.location;
  if (hostname !== "render.mrtreasure.cc" || pathname !== "/war-thunder-trees/") return null;
  const release = new URLSearchParams(search).get("mapReview");
  return release && /^map_[a-f0-9]{32}$/.test(release) ? release : null;
}
export const isMapReviewMode = () => getMapReviewRelease() !== null;
function reviewQuery(query: URLSearchParams) {
  const release = getMapReviewRelease();
  if (release) {
    if (query.has("releaseId") && query.get("releaseId") !== release)
      throw new Error("地图测试版本不一致");
    query.set("releaseId", release);
    query.set("review", "1");
  }
  return query;
}
function routeReadQuery(query: URLSearchParams) {
  if (isRegisteredMapPreview()) query.set("audience", "registered");
  return reviewQuery(query);
}
const hash = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
const heatmaps = new Map(Object.entries(heatmapCatalog.maps));
export const hasMapHeatmap = (mapId: string) => heatmaps.has(mapId);
export const getMapHeatmapSHA256 = (mapId: string) => heatmaps.get(mapId)?.sha256;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
function assetURL(v: unknown): v is string {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.hash &&
      ((u.hostname === "cdn.jsdelivr.net" &&
        /^\/gh\/MrTreasure\/oss-files@[a-f0-9]{40}\/war-thunder\//.test(u.pathname)) ||
        (u.hostname === "raw.githubusercontent.com" &&
          /^\/MrTreasure\/oss-files\/[a-f0-9]{40}\/war-thunder\//.test(u.pathname)) ||
        (u.hostname === "wtmaps.mrtreasure.cc" &&
          /^\/(ground-maps|wt-map-atlas)\//.test(u.pathname)))
    );
  } catch {
    return false;
  }
}
function validAsset(v: unknown): boolean {
  return (
    record(v) &&
    assetURL(v.url) &&
    digest(v.sha256) &&
    finite(v.bytes) &&
    v.bytes > 0 &&
    [v.rawUrl, v.fallbackUrl].every((u) => u === undefined || u === "" || assetURL(u))
  );
}
export function validateMapSnapshot(v: unknown): v is MapSnapshot {
  if (!record(v) || !id(v.releaseId) || !record(v.atlas)) return false;
  const a = v.atlas;
  if (
    !Array.isArray(a.maps) ||
    !a.maps.length ||
    a.maps.length > 1000 ||
    !record(a.icons) ||
    !Object.values(a.icons).every(validAsset) ||
    !Array.isArray(a.seasonalVariants)
  )
    return false;
  const seen = new Set<string>();
  for (const m of a.maps) {
    if (
      !record(m) ||
      !id(m.id) ||
      seen.has(m.id) ||
      typeof m.name !== "string" ||
      typeof m.english !== "string" ||
      !finite(m.width) ||
      m.width <= 0 ||
      !finite(m.height) ||
      m.height <= 0 ||
      !validAsset(m.base) ||
      !Array.isArray(m.layouts) ||
      !m.layouts.length ||
      !Array.isArray(m.thumbnails) ||
      !Array.isArray(m.guides) ||
      !Array.isArray(m.legacyGuideIds) ||
      (m.coordinateSpace === "image"
        ? !(m.bounds === null && m.grid === null && m.contours === null && m.contourImage === null)
        : (m.coordinateSpace !== undefined && m.coordinateSpace !== "world") ||
          !validAsset(m.contourImage) ||
          !Array.isArray(m.bounds) ||
          m.bounds.length !== 2 ||
          !m.bounds.every((b) => Array.isArray(b) && b.length === 2 && b.every(finite)) ||
          !record(m.grid) ||
          !record(m.grid.default_reference) ||
          !Array.isArray(m.grid.default_reference.origin_xz_m) ||
          m.grid.default_reference.origin_xz_m.length !== 2 ||
          !m.grid.default_reference.origin_xz_m.every(finite) ||
          !Array.isArray(m.grid.default_reference.step_xz_m) ||
          m.grid.default_reference.step_xz_m.length !== 2 ||
          !m.grid.default_reference.step_xz_m.every((n) => finite(n) && n > 0) ||
          !record(m.contours) ||
          !Array.isArray(m.contours.height_range_m) ||
          m.contours.height_range_m.length !== 2 ||
          !m.contours.height_range_m.every(finite))
    )
      return false;
    seen.add(m.id);
    const layouts = new Set<string>();
    for (const l of m.layouts) {
      if (
        !record(l) ||
        !id(l.id) ||
        layouts.has(l.id) ||
        typeof l.name !== "string" ||
        !(
          l.crop === null ||
          (Array.isArray(l.crop) && l.crop.length === 4 && l.crop.every(finite))
        ) ||
        !Array.isArray(l.marks) ||
        !l.marks.every(
          (p) =>
            record(p) &&
            ["spawn", "capture"].includes(String(p.kind)) &&
            finite(p.x) &&
            finite(p.y) &&
            finite(p.team) &&
            typeof p.label === "string" &&
            (p.bakedIntoBase === undefined || typeof p.bakedIntoBase === "boolean") &&
            (m.coordinateSpace !== "image" ||
              (p.world === null && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)),
        )
      )
        return false;
      layouts.add(l.id);
    }
    if (
      !m.thumbnails.every(
        (t) => record(t) && layouts.has(String(t.layoutId)) && validAsset(t.image),
      )
    )
      return false;
    if (
      m.guideSources !== undefined &&
      (!Array.isArray(m.guideSources) ||
        !m.guideSources.every(
          (g) =>
            record(g) &&
            typeof g.title === "string" &&
            typeof g.edition === "string" &&
            (g.author === undefined || typeof g.author === "string") &&
            isMapGuideSourceURL(g.source),
        ))
    )
      return false;
    if (
      !m.guides.every(
        (g) =>
          record(g) &&
          typeof g.title === "string" &&
          typeof g.source === "string" &&
          /^https:\/\/(www\.)?xiaoheihe\.cn\//.test(g.source),
      )
    )
      return false;
  }
  return a.seasonalVariants.every(
    (x) =>
      record(x) &&
      seen.has(String(x.mapId)) &&
      seen.has(String(x.sourceMapId)) &&
      record(x.layouts),
  );
}
export function mapGuides(atlas: GroundAtlas, mapId: string) {
  return relatedMapGuides(atlas, mapId);
}
export function routeIdentity(atlas: GroundAtlas, mapId: string, layoutId: string) {
  const v = atlas.seasonalVariants.find((v) => v.mapId === mapId);
  const layout = v && Object.entries(v.layouts).find(([k]) => k === layoutId)?.[1];
  return layout ? { mapId: v!.sourceMapId, layoutId: layout } : { mapId, layoutId };
}
async function readJSON(path: string, signal: AbortSignal, authorization?: string) {
  const response = await fetch(`${mapAPIBase}/${path}`, {
    credentials: "omit",
    cache: "no-cache",
    signal,
    headers: authorization
      ? { Authorization: authorization, Accept: "application/json" }
      : { Accept: "application/json" },
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 8 * 1024 * 1024) throw new Error("地图资料超过大小限制");
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!response.ok)
    throw new Error(
      record(value) && typeof value.message === "string" ? value.message : "地图服务暂时不可用",
    );
  if (response.headers.get("X-Content-SHA256") !== hash(bytes))
    throw new Error("地图资料完整性校验失败");
  return value;
}
export async function fetchMapSnapshot(signal: AbortSignal): Promise<MapSnapshot> {
  const reviewRelease = getMapReviewRelease();
  const authorization = reviewRelease ? statsHeaders().Authorization : undefined;
  if (reviewRelease && !authorization) throw new Error("请登录测试账号");
  const maps: GroundMap[] = [];
  let cursor: string | null = null;
  let first: Record<string, unknown> | null = null;
  do {
    const query = reviewQuery(new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) }));
    const page = await readJSON(`maps?${query}`, signal, authorization);
    if (reviewRelease && statsHeaders().Authorization !== authorization)
      throw new Error("登录身份已变化");
    if (
      !record(page) ||
      page.schemaVersion !== 1 ||
      !id(page.releaseId) ||
      !Array.isArray(page.items) ||
      !(page.nextCursor === null || typeof page.nextCursor === "string")
    )
      throw new Error("地图清单格式无效");
    if (
      (reviewRelease && page.releaseId !== reviewRelease) ||
      (first && page.releaseId !== first.releaseId)
    )
      throw new Error("地图清单版本不一致");
    first ||= page;
    maps.push(...(page.items as GroundMap[]));
    if (maps.length > 1000 || (page.nextCursor && page.nextCursor === cursor))
      throw new Error("地图分页无效");
    cursor = page.nextCursor as string | null;
  } while (cursor);
  const snapshot = {
    releaseId: first!.releaseId,
    atlas: {
      schemaVersion: 1,
      maps,
      icons: first!.icons,
      seasonalVariants: first!.seasonalVariants,
      projection: first!.projection,
    },
  };
  if (!validateMapSnapshot(snapshot)) throw new Error("地图资料格式或资源地址无效");
  return snapshot;
}
export async function fetchMapGuideIndex(
  releaseId: string,
  signal: AbortSignal,
  mapId?: string,
  layoutId?: string,
  team?: number,
): Promise<MapGuideIndex> {
  const authorization = statsHeaders().Authorization;
  if (!authorization)
    throw new Error(isMapReviewMode() ? "请登录测试账号" : "请登录后读取推荐走线");
  const q = new URLSearchParams({
    releaseId,
    guideSchema: "2",
    ...(mapId && layoutId ? { mapId, layoutId } : {}),
    ...(team ? { team: String(team) } : {}),
  });
  const value = await readJSON(`map-guides/routes?${routeReadQuery(q)}`, signal, authorization);
  if (statsHeaders().Authorization !== authorization) throw new Error("登录身份已变化");
  if (
    !record(value) ||
    value.schemaVersion !== 1 ||
    value.releaseId !== releaseId ||
    !Array.isArray(value.items) ||
    value.items.length > 1000 ||
    !value.items.every(validMapRoute) ||
    new Set(value.items.map((route: MapRoute) => route.id)).size !== value.items.length
  )
    throw new Error("走线索引格式无效");
  const featured = value.featuredGuides ?? [];
  if (
    !Array.isArray(featured) ||
    featured.length > 5000 ||
    !featured.every(
      (g) =>
        record(g) &&
        id(g.id) &&
        id(g.mapId) &&
        typeof g.title === "string" &&
        g.title.length > 0 &&
        g.title.length <= 500 &&
        typeof g.author === "string" &&
        g.author.length <= 200 &&
        typeof g.edition === "string" &&
        g.edition.length <= 100 &&
        isMapGuideSourceURL(g.source),
    )
  )
    throw new Error("精品攻略清单格式无效");
  return { routes: value.items, featuredGuides: featured as FeaturedMapGuide[] };
}
export async function fetchMapRouteSVG(
  route: MapRoute,
  releaseId: string,
  signal: AbortSignal,
): Promise<Blob> {
  const authorization = statsHeaders().Authorization;
  if (!authorization)
    throw new Error(isMapReviewMode() ? "请登录测试账号" : "请登录后读取推荐走线");
  const response = await fetch(
    `${mapAPIBase}/${route.svg.path}?${routeReadQuery(new URLSearchParams({ releaseId }))}`,
    {
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: authorization },
      signal,
    },
  );
  if (!response.ok)
    throw new Error(
      response.status === 401 || response.status === 403
        ? "登录或走线读取权限已失效"
        : "推荐走线暂时无法读取",
    );
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (
    bytes.length !== route.svg.bytes ||
    bytes.length > 262144 ||
    hash(bytes) !== route.svg.sha256 ||
    response.headers.get("X-Map-Release") !== releaseId ||
    statsHeaders().Authorization !== authorization
  )
    throw new Error("走线文件版本或哈希校验失败");
  return new Blob([bytes], { type: "image/svg+xml" });
}
export async function fetchMapHeatmap(mapId: string, signal: AbortSignal): Promise<Blob> {
  const authorization = statsHeaders().Authorization;
  if (!isRegisteredMapPreview() || !authorization) throw new Error("请先登录后查看热力图");
  const asset = heatmaps.get(mapId);
  if (!asset) throw new Error("没有收录这张地图的热力图");
  const { commit, directory } = heatmapCatalog;
  const path = `${directory}/${encodeURIComponent(mapId)}.png`;
  const sources = [
    `https://cdn.jsdelivr.net/gh/MrTreasure/oss-files@${commit}/${path}`,
    `https://raw.githubusercontent.com/MrTreasure/oss-files/${commit}/${path}`,
  ];
  for (const url of sources) {
    signal.throwIfAborted();
    if (statsHeaders().Authorization !== authorization) throw new Error("登录身份已变化");
    try {
      const response = await fetch(url, {
        credentials: "omit",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok || response.headers.get("Content-Type")?.split(";")[0] !== "image/png") {
        await response.body?.cancel();
        continue;
      }
      const body = await response.arrayBuffer();
      if (body.byteLength !== asset.bytes || hash(new Uint8Array(body)) !== asset.sha256) continue;
      signal.throwIfAborted();
      if (statsHeaders().Authorization === authorization)
        return new Blob([body], { type: "image/png" });
    } catch {
      signal.throwIfAborted();
    }
  }
  if (statsHeaders().Authorization !== authorization) throw new Error("登录身份已变化");
  throw new Error("热力图暂时无法从图床读取");
}
