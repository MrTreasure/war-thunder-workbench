import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/buying")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../BuyingBoard"), "BuyingBoard"),
});
