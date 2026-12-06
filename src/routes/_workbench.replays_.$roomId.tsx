import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/_workbench/replays_/$roomId")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../ReplayMapDetail"), "ReplayMapDetail"),
});
