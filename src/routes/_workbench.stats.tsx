import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import type { RecentMatchMode } from "../player-recent-matches-api";
export const Route = createFileRoute("/_workbench/stats")({
  codeSplitGroupings: [],
  validateSearch: (
    search: Record<string, unknown>,
  ): { player?: string; view?: string; snapshot?: string; uid?: string; recentMode?: RecentMatchMode; recentPage?: number } => ({
    snapshot:
      typeof search.snapshot === "string" && /^snap_[A-Za-z0-9_-]{10,60}$/.test(search.snapshot)
        ? search.snapshot
        : undefined,
    uid:
      typeof search.uid === "string" && /^[0-9]{1,20}$/.test(search.uid) ? search.uid : undefined,
    player: typeof search.player === "string" ? search.player : undefined,
    recentMode:
      search.recentMode === "ab" || search.recentMode === "rb" || search.recentMode === "sb"
        ? search.recentMode
        : undefined,
    recentPage:
      typeof search.recentPage === "number" && Number.isInteger(search.recentPage) &&
      search.recentPage > 1 && search.recentPage <= 100 ? search.recentPage : undefined,
    view:
      search.view === "report" ||
      search.view === "rankings" ||
      search.view === "recent" ||
      search.view === "analysis"
        ? search.view
        : undefined,
  }),
  component: lazyRouteComponent(() => import("../PlayerStats"), "PlayerStats"),
});
