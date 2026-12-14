import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/_workbench/training/")({
  codeSplitGroupings: [],
  validateSearch: (search: Record<string, unknown>): { mode?: "cas" | "air" } => ({
    mode: search.mode === "air" ? "air" : "cas",
  }),
  component: lazyRouteComponent(() => import("../AiTraining"), "AiTraining"),
});
