import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/red-tickets")({
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import("../RedTicketsPage"), "RedTicketsPage"),
});
