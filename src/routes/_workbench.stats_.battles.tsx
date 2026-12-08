import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/stats_/battles")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../RecentBattles")),
});
