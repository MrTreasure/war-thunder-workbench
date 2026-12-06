import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/_workbench/replays/")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../ReplayRecentPage"), "ReplayRecentPage"),
});
