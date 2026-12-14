import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
export const Route = createFileRoute("/_workbench/collection")({
  codeSplitGroupings: [],
  validateSearch: (params: Record<string, unknown>): { item?: string } =>
    typeof params.item === "string" && params.item.length <= 256 ? { item: params.item } : {},
  component: lazyRouteComponent(() => import("../CollectionPage"), "CollectionPage"),
});
