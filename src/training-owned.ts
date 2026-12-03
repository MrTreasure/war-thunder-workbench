import { useEffect, useMemo, useState } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace } from "./workspace-context";
import { useVehicleFacts } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import bootstrap from "./generated/bootstrap.json";
import { getTrainingLoadouts } from "./training-builder";
import type { TrainingOwnedAircraft, TrainingOwnedState } from "./TrainingPlayerConfiguration";

export function useTrainingOwnedAircraft(country: string): TrainingOwnedState {
  const account = useWorkbenchAccount(),
    workspace = useAccountWorkspace(),
    facts = useVehicleFacts();
  const [flight, setFlight] = useState<{ key: string; busy: boolean; error: string }>({
    key: "",
    busy: false,
    error: "",
  });
  const owner = account.user?.id || "";
  const current = workspace?.userId === owner ? workspace : null;
  const binding = current?.consented ? current.binding : null;
  const owned = useMemo(
    () => binding?.vehicles.filter((unit) => unit.category === "aviation") || [],
    [binding],
  );
  const counts = new Map<string, number>();
  for (const unit of owned) counts.set(unit.country, (counts.get(unit.country) || 0) + 1);
  const countries = [...counts]
    .filter(([key]) => Object.hasOwn(bootstrap.countries, key))
    .map(([key, count]) => ({
      key,
      count,
      label: (bootstrap.countries as Record<string, string>)[key],
      flag: (bootstrap.flags as Record<string, string>)[key],
    }));
  const key = `${owner}:${binding?.uid || ""}:${country}`;
  const canLoad = Boolean(owner && current?.ready && binding && counts.has(country));
  useEffect(() => {
    if (!canLoad) return;
    let cancelled = false;
    void vehicleStore
      .ensure(country)
      .then(() => {
        if (!cancelled) setFlight({ key, busy: false, error: "" });
      })
      .catch(() => {
        if (!cancelled)
          setFlight({ key, busy: false, error: "国家载具资料加载失败，请重新选择或刷新。" });
      });
    return () => {
      cancelled = true;
    };
  }, [canLoad, country, key]);
  const aircraft = useMemo<TrainingOwnedAircraft[]>(() => {
    if (!canLoad || flight.key !== key || flight.busy || flight.error) return [];
    return owned
      .filter((unit) => unit.country === country)
      .flatMap((unit) => {
        const detail = facts.get(unit.id);
        if (!detail || detail.country !== country || detail.category !== "aviation") return [];
        return [
          {
            id: unit.id,
            name: detail.name,
            countryKey: country,
            countryFlag: {
              id: country,
              name: (bootstrap.countries as Record<string, string>)[country],
              url: (bootstrap.flags as Record<string, string>)[country],
            },
            unit: { ...detail, id: unit.id, name: detail.name },
            loadouts: getTrainingLoadouts(unit.id),
          },
        ];
      });
  }, [canLoad, flight.key, flight.busy, flight.error, key, owned, facts, country]);
  const [refreshing, setRefreshing] = useState(false),
    [refreshError, setRefreshError] = useState("");
  const reload = () => {
    if (!current || refreshing) return;
    setRefreshing(true);
    setRefreshError("");
    void current
      .refreshOwnedGarage()
      .catch(() => setRefreshError("车库刷新失败，已保留现有拥有记录。"))
      .finally(() => setRefreshing(false));
  };
  const status = !owner
    ? "signed-out"
    : account.initializing ||
        !current?.ready ||
        refreshing ||
        (canLoad && (flight.key !== key || flight.busy))
      ? "loading"
      : refreshError || (canLoad && flight.error)
        ? "error"
        : "ready";
  return {
    status,
    aircraft,
    countries,
    bound: Boolean(binding),
    login: async () => {
      await account.login();
    },
    openAccount: () => current?.open(),
    refreshedAt: binding?.fetchedAt,
    reload,
    message:
      refreshError ||
      (canLoad && flight.error) ||
      (!binding && owner ? "请先在账号中绑定游戏账号，载入真实拥有的载具。" : undefined),
  };
}
