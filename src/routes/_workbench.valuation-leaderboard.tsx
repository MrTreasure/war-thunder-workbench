import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { valuationBoardSearch } from "../valuation-leaderboard-navigation";

export const Route = createFileRoute("/_workbench/valuation-leaderboard")({
  codeSplitGroupings: [],
  validateSearch: valuationBoardSearch,
  component: lazyRouteComponent(
    () => import("../ValuationLeaderboardPage"),
    "ValuationLeaderboardPage",
  ),
});
