import type { BattleDetailsData } from "./battle-details-model";
export type GaijinStatus = {
  status: "connected" | "disconnected" | "expired" | "verification_required";
  uid?: string;
  challenge?: string;
  email?: boolean;
  gaijinPass?: boolean;
};
export type GaijinProfile = {
  uid: string;
  fetchedAt: string;
  cacheExpiresAt?: string;
  owned: string[];
  hangar?: { parts: Record<string, string[]>; talismans: string[] };
  modificationProgress?: Record<string, number>;
  units: { id: string; progress: number | null; status: number | null }[];
  current: { country: string; category: string; id: string }[];
};
export type GaijinBattle = {
  premiumApplied?: boolean;
  assists?: number | null;
  captures?: number | null;
  details?: BattleDetailsData;
  id: string;
  time: number;
  mission: string;
  locName?: string;
  country: string;
  mode: string;
  win: boolean | null;
  earlyLeave: boolean;
  seconds: number | null;
  score: number | null;
  silverLions: number | null;
  researchPoints: number | null;
  playedVehicles: string[];
  vehicleCombat?: {
    id: string;
    kills: number | null;
    criticalHits: number | null;
    deaths: number | null;
    deathsEstimated?: boolean;
  }[];
  ammunitionCost: number | null;
  respawnCost: number | null;
  boosters: string[];
  research: {
    id: string;
    kind: "vehicle" | "modification";
    modificationId?: string | null;
    rp: number | null;
  }[];
};
export {
  remainingResearchPoints,
  personalVehicleResearchDisplay,
  researchProgressPercent,
} from "./vehicle-research-display.ts";
