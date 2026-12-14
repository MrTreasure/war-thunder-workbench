import { createFileRoute, redirect } from "@tanstack/react-router";
// Keep the old decal bookmark on the unified collection page.
export const Route = createFileRoute("/_workbench/decals")({
  codeSplitGroupings: [],
  beforeLoad: () => {
    throw redirect({ to: "/collection", replace: true });
  },
});
