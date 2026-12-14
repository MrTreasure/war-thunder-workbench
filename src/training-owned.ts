import { useEffect, useMemo, useState } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace } from "./workspace-context";
import { useVehicleFacts } from "./vehicle-catalog";
import { vehicleStore } from "./vehicle-store";
import { statsRequest, type PlayerProfile } from "./player-stats-api";
import type { OwnedGarage } from "./player-rankings-api";
import { homeVehiclePresentation } from "./home-dashboard-model";
import bootstrap from "./generated/bootstrap.json";
import { getTrainingLoadouts } from "./training-builder";
import type { TrainingOwnedAircraft, TrainingOwnedState } from "./TrainingPlayerConfiguration";

export function useTrainingOwnedAircraft(_country: string, selectedAircraftId = ""): TrainingOwnedState {
  const account = useWorkbenchAccount(), workspace = useAccountWorkspace(), facts = useVehicleFacts();
  const owner = account.user?.id || "";
  const current = workspace?.userId === owner ? workspace : null;
  const binding = current?.consented ? current.binding : null;
  const uid = binding?.uid || "";
  const key = `${owner}:${account.identityVersion}:${uid}`;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{key: string; revision: number; garage?: OwnedGarage; error?: string}>({key: "", revision: -1});
  const canLoad = Boolean(owner && current?.ready && uid);
  const sync = current?.syncOwnedGarage;
  useEffect(() => {
    if (!canLoad) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const profile = await statsRequest<PlayerProfile>("account/game-binding/profile", undefined, controller.signal);
        if (profile.uid !== uid) throw Error("绑定账号已变化，请刷新页面。");
        const garage = await statsRequest<OwnedGarage>(`players/${encodeURIComponent(profile.snapshotId)}/garage`, undefined, controller.signal);
        if (garage.uid !== uid || garage.snapshotId !== profile.snapshotId) throw Error("车库身份不一致，请刷新页面。");
        if (!controller.signal.aborted) {
          sync?.(garage);
          setResult({key, revision, garage});
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult({key, revision, error: error instanceof Error ? error.message : "车库加载失败，请重试。"});
      }
    })();
    return () => controller.abort();
  }, [canLoad, key, uid, revision, sync]);
  const garage = result.key === key ? result.garage : undefined;
  const selectedCountry = garage?.vehicles.find(unit => unit.id === selectedAircraftId)?.country;
  useEffect(() => {
    if (selectedCountry && Object.hasOwn(bootstrap.countries, selectedCountry))
      void vehicleStore.ensure(selectedCountry).catch(() => {});
  }, [selectedCountry]);
  const aircraft = useMemo<TrainingOwnedAircraft[]>(() => (garage?.vehicles || []).flatMap(unit => {
    if (unit.category !== "aviation" && unit.category !== "helicopters") return [];
    const country = unit.country;
    if (!Object.hasOwn(bootstrap.countries, country)) return [];
    const detail = facts.get(unit.id) || homeVehiclePresentation(unit.id)?.card;
    return [{id: unit.id, name: detail?.name || unit.name, countryKey: country,
      category: unit.category, rank: detail?.rank || unit.rank || undefined,
      countryFlag: {id: country, name: (bootstrap.countries as Record<string,string>)[country], url: (bootstrap.flags as Record<string,string>)[country]},
      unit: {...unit, ...detail, id: unit.id, name: detail?.name || unit.name},
      loadouts: getTrainingLoadouts(unit.id)}];
  }), [garage, facts]);
  const counts = new Map<string, number>();
  for (const unit of aircraft) counts.set(unit.countryKey, (counts.get(unit.countryKey) || 0) + 1);
  const countries = [...counts].map(([country, count]) => ({key: country, count,
    label: (bootstrap.countries as Record<string,string>)[country], flag: (bootstrap.flags as Record<string,string>)[country]}));
  const pending = canLoad && (result.key !== key || result.revision !== revision);
  return {status: !owner ? "signed-out" : account.initializing || !current?.ready || pending ? "loading" : result.key === key && result.error ? "error" : "ready",
    aircraft, countries, bound: Boolean(binding), login: async () => {await account.login();}, openAccount: () => current?.open(),
    refreshedAt: garage?.fetchedAt, reload: () => setRevision(value => value + 1),
    message: result.key === key && result.error || (!binding && owner ? "请先在账号中绑定游戏账号，载入真实拥有的载具。" : undefined)};
}
