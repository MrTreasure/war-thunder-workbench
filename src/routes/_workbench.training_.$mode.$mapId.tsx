import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

const CasTraining = lazyRouteComponent(() => import("../CasTraining"), "CasTraining");
const AirTraining = lazyRouteComponent(() => import("../AirTraining"), "AirTraining");

export const Route = createFileRoute("/_workbench/training_/$mode/$mapId")({
  codeSplitGroupings: [],
  component: TrainingMap,
});

function TrainingMap() {
  const { mode } = Route.useParams();
  return mode === "air" ? <AirTraining /> : <CasTraining />;
}
