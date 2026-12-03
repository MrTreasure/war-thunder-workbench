import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/_workbench/training_/$mode/$mapId")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../CasTraining"), "CasTraining"),
});
