import {t} from "./i18n/core";
import { useEffect, useState } from "react";
import type { CommunityPage, CommunityPost } from "./lineup-community-api";
import type { Lineup } from "./lineups";

type Library<T> = {
  items: T[];
  publishedFavorites?: Record<string, number>;
  countryCounts?: Record<string, number>;
};
type Reference = { id: string; favorite?: boolean; mine?: boolean };
export const loadoutName = (name: string) =>
  name.replace(/\s*[·•]\s*(?:自定义挂载|挂载方案)$/u, "").trim() || name;
export const lineupReference = (post: CommunityPost): Lineup => ({
  id: post.id,
  name: post.author + " · " + post.rating,
  battleType: post.battle,
  slots: post.slots,
  activeAircraft: post.activeAircraft || null,
});

// Favorites are server-owned links. Never write public content to a private document.
export async function lineupFavorites(
  read: (path: string, body?: unknown, signal?: AbortSignal) => Promise<CommunityPage>,
  signal: AbortSignal,
  country: string,
) {
  const filter = country ? "&country=" + encodeURIComponent(country) : "";
  const records = new Map<string, CommunityPost>();
  for (let page = 1; page <= 1000; page++) {
    const result = await read("posts?favorites=1&page=" + page + filter, undefined, signal);
    if (!Array.isArray(result.items) || result.items.some((x) => x.mine || x.favorite !== true))
      throw Error(t("收藏列表暂不可用。"));
    const previous = records.size;
    for (const item of result.items) records.set(item.id, item);
    if (!result.hasMore)
      return {
        items: [...records.values()],
        countryCounts: result.countryCounts,
        publishedFavorites: result.publishedFavorites,
      };
    if (records.size === previous || signal.aborted) break;
  }
  throw Error(t("收藏列表未完整加载，请刷新。"));
}

export function useReferences<T extends Reference>(
  scope: string,
  fetchList: (signal: AbortSignal) => Promise<Library<T>>,
  remove: (id: string) => Promise<unknown>,
) {
  const [state, setState] = useState<Library<T> & { scope: string; error: string }>({
    scope: "",
    items: [],
    error: "",
  });
  const [revision, setRevision] = useState(0);
  const [working, setWorking] = useState("");
  const refresh = () => setRevision((v) => v + 1);
  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    const reload = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", reload);
    void fetchList(controller.signal)
      .then(({ items, publishedFavorites, countryCounts }) => {
        if (!controller.signal.aborted)
          setState({
            scope,
            publishedFavorites,
            countryCounts,
            items: items.filter((x) => x.favorite === true && !x.mine),
            error: "",
          });
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setState({ scope, items: [], error: e instanceof Error ? e.message : t("收藏读取失败") });
      });
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", reload);
    };
  }, [scope, revision, fetchList]);
  async function unstar(id: string) {
    if (working) return;
    setWorking(id);
    try {
      await remove(id);
      setState((prev) =>
        prev.scope === scope
          ? { ...prev, items: prev.items.filter((x) => x.id !== id), error: "" }
          : prev,
      );
      refresh();
    } catch (e) {
      setState((prev) =>
        prev.scope === scope
          ? { ...prev, error: e instanceof Error ? e.message : t("取消收藏失败") }
          : prev,
      );
    } finally {
      setWorking("");
    }
  }
  return {
    publishedFavorites: scope && scope === state.scope ? state.publishedFavorites : undefined,
    countryCounts: scope && scope === state.scope ? state.countryCounts : undefined,
    items: scope && scope === state.scope ? state.items : [],
    error: scope && scope === state.scope ? state.error : "",
    unstar,
    working,
    refresh,
  };
}
