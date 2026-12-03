import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/_workbench/training")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../CasTraining"), "CasTraining"),
});
