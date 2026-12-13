import "../workbench-appearance";
import { AppFooter } from "../components/AppFooter";
import { AccountWorkspaceProvider } from "../AccountWorkspace";
import { Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { ErrorBoundary, WorkbenchProvider } from "../Workbench";
import { WorkbenchAccountProvider } from "../WorkbenchAccount";
import { AppHeader } from "../components/AppHeader";
import { GaijinProvider } from "../GaijinContext";
import { GaijinFeatureSwitches } from "../GaijinFeatureSwitches";
import { workbenchPage } from "../features";
// The two pages share this workspace; avoid serial startup requests for tiny route adapters.
export const Route = createFileRoute("/_workbench")({
  codeSplitGroupings: [],
  component: WorkbenchLayout,
});
function WorkbenchLayout() {
  const identityOnly = useRouterState({
    select: (state) => workbenchPage(state.location.pathname) === "weakpoints",
  });
  const immersiveReplay = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === "/_workbench/replays_/$roomId"),
  });
  return (
    <div className="workbench-layout">
      <ErrorBoundary>
        <WorkbenchAccountProvider identityOnly={identityOnly}>
          <GaijinFeatureSwitches>
            <GaijinProvider>
              <AccountWorkspaceProvider>
                <WorkbenchProvider>
                  {!immersiveReplay && <AppHeader />}
                  <div
                    className="workbench-content"
                    id="workbench-content"
                    data-scroll-restoration-id="workbench-content"
                  >
                    <Outlet />
                  </div>
                  {!immersiveReplay && <AppFooter />}
                </WorkbenchProvider>
              </AccountWorkspaceProvider>
            </GaijinProvider>
          </GaijinFeatureSwitches>
        </WorkbenchAccountProvider>
      </ErrorBoundary>
    </div>
  );
}
