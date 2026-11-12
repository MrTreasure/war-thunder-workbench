import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/more")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../MoreFunctions"), "MoreFunctions"),
});
