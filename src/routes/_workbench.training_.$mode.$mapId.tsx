import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

const CasTraining = lazyRouteComponent(() => import("../CasTraining"), "CasTraining");

export const Route = createFileRoute("/_workbench/training_/$mode/$mapId")({
  codeSplitGroupings: [],
  component: CasTraining,
});
