import type { GameBinding } from "./workspace-context";
import type { GaijinProfile, GaijinStatus } from "./gaijin-model";

export function ownedVehicleSource(
  authenticated: boolean,
  binding: GameBinding | null | undefined,
  status: GaijinStatus | null,
  profile: GaijinProfile | null,
) {
  if (!authenticated) return new Set<string>();
  if (status?.status === "connected") {
    if (profile && profile.uid === status.uid) return new Set(profile.owned);
    return new Set(
      binding && binding.uid === status.uid ? binding.vehicles.map((unit) => unit.id) : [],
    );
  }
  return new Set(binding?.vehicles.map((unit) => unit.id) ?? []);
}
