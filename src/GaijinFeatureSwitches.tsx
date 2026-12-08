import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { gaijinRequest } from "./gaijin-request";
import { parseFeatureSwitches, type FeatureSwitches } from "./feature-access";
const FeatureContext = createContext<FeatureSwitches>({});
export const useGaijinFeatures = () => useContext(FeatureContext);
export function GaijinFeatureSwitches({ children }: { children: ReactNode }) {
  const { user, identityVersion } = useWorkbenchAccount();
  const scope = `${user?.id}:${identityVersion}`;
  const [saved, setSaved] = useState<{ scope: string; flags: FeatureSwitches } | null>(null);
  useEffect(() => {
    if (!user?.id) return;
    const setFlags = (flags: FeatureSwitches) => setSaved({ scope, flags });
    const controller = new AbortController();
    let updated = 0,
      flight = false;
    const refresh = () => {
      if (document.hidden || flight || Date.now() - updated < 30_000) return;
      flight = true;
      void gaijinRequest<Parameters<typeof parseFeatureSwitches>[0]>(
        "feature-switches",
        undefined,
        controller.signal,
      )
        .then((value) => {
          if (!controller.signal.aborted) setFlags(parseFeatureSwitches(value));
        })
        .catch(() => {
          if (!controller.signal.aborted) setFlags({});
        })
        .finally(() => {
          flight = false;
          updated = Date.now();
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [user?.id, scope]);
  return (
    <FeatureContext value={saved?.scope === scope ? saved.flags : {}}>{children}</FeatureContext>
  );
}
