import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/silver-crate")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../SilverCrateDemo")),
});
