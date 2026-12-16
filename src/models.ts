export type Mode = "ab" | "rb" | "sb";
export type VehiclePerformanceStage = "stock" | "spaded" | "expert" | "ace";
export type VehicleReferenceStatus =
  | "available"
  | "none"
  | "not_provided"
  | "parse_failed"
  | "not_collected"
  | "not_applicable";
export interface WikiReferenceSource {
  schemaVersion: 1;
  vehicleId: string;
  source: string;
  checkedAt: string;
  htmlSha256: string;
  parserVersion: string;
  status: VehicleReferenceStatus;
}
export interface WikiPerformanceMetric {
  id: string;
  label: string;
  unit: string;
  altitudeM: number | null;
  crewDependent: boolean;
  weaponName?: string | null;
  direction?: "higher" | "lower" | null;
  modes: Partial<Record<"ab" | "rb", Record<VehiclePerformanceStage, number | null>>>;
  sourceBasis: Partial<Record<VehiclePerformanceStage, string | null>>;
}
export interface WikiPerformance extends WikiReferenceSource {
  implementedUpdates?: { version: string; source: string; checkedAt: string; text: string }[];
  metrics: WikiPerformanceMetric[];
  groundCombat?: WikiGroundCombat;
  equipment?: WikiVehicleEquipment;
}
export interface WikiVehicleEquipment extends WikiReferenceSource {
  features: {
    id: string;
    kind: string;
    name: string;
    weaponName: string | null;
    source: string | null;
    parameters: WikiWeaponParameter[];
  }[];
  properties: WikiWeaponParameter[];
  optics: WikiWeaponParameter[];
}
export interface WikiGroundShell {
  id: string;
  name: string;
  type: string;
  beltFilling: string | null;
  imageUrl: string | null;
  caliberMm: number | null;
  velocityMps: number | null;
  massKg: number | null;
  tntKg: number | null;
  parameters: WikiWeaponParameter[];
  penetration: { distanceM: number; mm: number | null }[];
  penetrationAngles: { distanceM: number; angleDeg: number; mm: number | null }[];
}
export interface WikiGroundWeapon {
  id: string;
  name: string;
  ammunition: number | null;
  reload?: WikiPerformanceMetric | null;
  shells: WikiGroundShell[];
}
export interface WikiGroundCombat extends WikiReferenceSource {
  armorTypes?: string[];
  equivalentArmorStatus?: VehicleReferenceStatus;
  armorStatus: VehicleReferenceStatus;
  weaponsStatus: VehicleReferenceStatus;
  armor: { id: string; label: string; front: string; side: string; rear: string }[];
  weapons: WikiGroundWeapon[];
}
export interface WikiWeaponParameter {
  id: string;
  label: string;
  value: string;
}
export interface WikiLoadoutOption {
  optionId: string;
  weaponId: string | null;
  name: string;
  count?: number | null;
  source?: string | null;
  imageUrl?: string | null;
  weightKg: number | null;
  stations: { hardpointId: string; count: number | null }[];
  parameters: WikiWeaponParameter[];
}
export interface WikiLoadouts extends WikiReferenceSource {
  rulesSchemaVersion?: 1;
  constraintNotes?: string[];
  rules?: {
    id: string;
    kind: "exclusive";
    weapons: string[];
    message: string;
    source: string;
    checkedAt: string;
  }[];
  limits: { id: string; label: string; value: number | null; unit: string }[];
  presets: {
    id: string;
    label: string;
    items: {
      name: string;
      count: number | null;
      weaponId: string | null;
      source?: string | null;
      imageUrl?: string | null;
      parameters?: WikiWeaponParameter[];
    }[];
  }[];
  hardpoints: { id: string; label: string; side?: "left" | "right" | "center" | null }[];
  compatibility: WikiLoadoutOption[];
}
export interface WikiVehicleDetails {
  performance?: WikiPerformance;
  loadouts?: WikiLoadouts;
  rewardStatus?: { state: "not_listed"; source: string; checkedAt: string; sha256: string };
  purchase?: {
    currency: "SL" | "GE";
    amount: number;
    source: string;
    checkedAt: string;
    sha256: string;
  };
  rewards?: {
    source: string;
    checkedAt: string;
    sha256: string;
    rp: {
      factor: number;
      basePercent: Partial<Record<Mode, number>>;
      percent: Partial<Record<Mode, number>>;
    };
    sl: {
      factor: number;
      basePercent: Partial<Record<Mode, number>>;
      percent: Partial<Record<Mode, number>>;
    };
  };
}
export interface PackPrice {
  availability?: "preorder";
  productId: string;
  title: string | null;
  currency: "CNY";
  amountCents: number | null;
  regularAmountCents: number | null;
  status: "priced" | "unavailable";
  reason?: "not_listed" | "no_cny_price";
  source: string;
  finalUrl: string;
  checkedAt: string;
  sha256: string;
}
export interface GroundFireArcWeapon {
  id: string;
  configIndex: number;
  trigger: string | null;
  triggerGroup: string | null;
  weaponPath: string | null;
  turret: { head: string | null; gun: string | null };
  defaultYaw: number | null;
  defaultPitch: number | null;
  isDummy: boolean;
  limits: { yaw: [number, number] | null; pitch: [number, number] | null };
  limitsTable: { id: string; yaw: [number, number]; pitch: [number, number] }[];
  unparsedLimits: unknown;
  unparsedLimitsTable: unknown;
  sourcePointer: string;
}
export interface GroundFireArcs {
  schemaVersion: 1;
  sourceKind: "datamine";
  vehicleId: string;
  status: "available" | "not_provided" | "source_absent";
  baseStatus: "available" | "not_provided" | "source_absent";
  commit: string;
  gameVersion: string;
  checkedAt: string;
  angleUnit: "degrees";
  coordinateBasis: "source-node-local";
  runtimeComposition: "not-resolved";
  source: {
    path: string;
    url: string;
    bytes: number;
    sha256: string;
    gitBlobSha1: string;
    checkedAt: string;
  } | null;
  expectedSourcePath?: string;
  weapons: GroundFireArcWeapon[];
  variants: { modificationId: string; sourcePointer: string; weapons: GroundFireArcWeapon[] }[];
}
export interface Vehicle {
  release?: {
    status: "released" | "preview";
    date: string | null;
    recentDays: number;
    announcement?: string;
    silverCost?: number | null;
  };
  datamineParameters?: {
    commit: string;
    version: string;
    checkedAt: string;
    sources: { path: string; url: string; bytes: number; sha256: string; checkedAt: string }[];
    values: {
      label: string;
      value: number | boolean;
      unit: string;
      pointer: string;
      sourceIndex: number;
    }[];
  };
  datamineAircraft?: {
    commit: string;
    version: string;
    checkedAt: string;
    source: { url: string; sha256: string; bytes: number };
    parameters: { key: string; label: string; value: number; unit: string; pointer: string }[];
    hardpoints: { index: number; label: string | number | null; options: string[] }[];
  };
  datamineRewards?: import("./datamine-reward-values.mjs").DatamineRewards;
  groundFireArcs?: GroundFireArcs;
  datamineConfig?: {
    schemaVersion: 1;
    commit: string;
    version: string;
    checkedAt: string;
    fields: Record<string, { present: boolean; value: unknown }>;
  };
  dataminePreview?: {
    releaseDate: string | null;
    hiddenInGame: boolean;
    silverCost: number | null;
  };
  provenance?: {
    source: string;
    sourceLabel: string;
    version: string;
    checkedAt: string;
    announcement: string;
  };
  wikiDetails?: WikiVehicleDetails;
  id: string;
  name: string;
  nameEn?: string;
  nameRu?: string | null;
  nameJa?: string | null;
  nameZhCN?: string | null;
  localizationKey?: string;
  req: string | null;
  premium: boolean;
  kind: string;
  role: string | null;
  br: Partial<Record<Mode | "trb" | "tsb", number>>;
  imageUrl: string;
  thumbnailUrl: string;
  price: number | null;
  packPrice?: PackPrice;
  marketPrice?: MarketPrice;
  acquisition?: {
    kind: string;
    label: string;
    reason: string;
    source: string;
    checkedAt: string;
    sha256: string;
    availabilityLabel?: string;
    availabilityReason?: string;
  };
  gePrice?: {
    saleStartsAt?: string;
    saleEndsAt?: string;
    regularGe: number;
    historicalSaleGe: number;
    promotionPercent: number;
    source: string;
    checkedAt: string;
    priceBasis: string;
  };
  store: string | null;
  market: string | null;
  side: "research" | "special";
  rank: string;
  rp?: number;
  rpCheckedAt?: string;
}
export interface MarketPrice {
  currency: "GJN";
  amountGjnCents: number | null;
  lowestAskGjnCents: number | null;
  referenceCnyCents: number | null;
  referenceLimitGjnCents: number | null;
  quoteKind: "lowest-ask" | "user-reference-limit" | "no-sell-orders";
  source: string;
  checkedAt: string;
  fxDate: string;
}
export interface TreeNode {
  id: string;
  name: string;
  nameEn?: string;
  nameRu?: string | null;
  nameJa?: string | null;
  nameZhCN?: string | null;
  localizationKey?: string;
  group: boolean;
  variant: boolean;
  row: number;
  column: number;
  req: string | null;
  members: Vehicle[];
}
export interface Rank {
  rank: string;
  research: TreeNode[];
  special: TreeNode[];
  rows: number;
}
export interface Tree {
  ranks: Rank[];
  columns: number;
  specialColumns: number;
  edges: { from: string; to: string; sourceReq: string }[];
  counts: { total: number; research: number; special: number; groups: number };
}
export interface PlanningData {
  source: string;
  sourceLabel: string;
  checkedAt: string;
  gates: Record<string, Record<string, Record<string, number>>>;
}
export interface LineupRules {
  schemaVersion: number;
  maxSlots: number;
  alphabet: string;
  emptyCode: string;
  countryCodes: Record<string, string>;
  matchmakingSpreadSteps: number;
  airArcadeGapSteps: number;
  airArcadeMaxReductionSteps: number;
  navalAircraftMaxExtraSteps: number;
  sources: { url: string; note?: string }[];
}
export interface Catalog {
  lineup: LineupRules;
  schemaVersion: number;
  countries: Record<string, string>;
  categories: Record<string, string>;
  flags: Record<string, string>;
  checkedAt: string;
  sources: Record<string, { url: string; sha256: string }>;
  trees: Record<string, Record<string, Tree | null>>;
  planning: PlanningData;
  roles: Record<string, string>;
  kinds: Record<string, string>;
  lineupKinds: Record<string, string>;
}
export interface Modification {
  imageUrl?: string;
  tier?: number;
  position?: { group: number; row: number; column: number };
  id: string;
  name: string;
  nameEn?: string;
  nameRu?: string | null;
  nameJa?: string | null;
  nameZhCN?: string | null;
  localizationKey?: string;
  rp: number | null;
}
export interface ModificationData {
  presentation?: { groups: { name: string; columns: number }[]; source: string; checkedAt: string };
  allUnlockedByDefault: boolean;
  unitId: string;
  totalRp: number | null;
  items: Modification[];
  itemSumRp: number;
  itemCostsComplete: boolean;
  status: "verified" | "unavailable";
  source: string;
  checkedAt: string;
  sha256: string;
}
export type Modifications = Record<string, ModificationData>;
export interface Profile {
  target: string;
  owned: string[];
  ownedImport?: { ids: string[]; uid: string; nickname: string; fetchedAt: string };
  pins: string[];
  banned: string[];
  costs: Record<string, number>;
  gates: Record<string, number>;
  unlocked: number;
  progress: number;
  price: string;
}
export interface IndexedVehicle extends Vehicle {
  rankNumber: number;
  node: TreeNode;
}
export interface CartLine {
  key: string;
  unitId: string;
  name: string;
  rank?: string;
  reason?: string;
  nameEn?: string;
  nameRu?: string | null;
  nameJa?: string | null;
  nameZhCN?: string | null;
  localizationKey?: string;
  rp: number;
  rateCents: number;
  kind: "vehicle" | "modifications";
  country: string;
  category: string;
  remainingBefore: number;
  basis: string;
}
export interface CartItem {
  id: string;
  title: string;
  kind: "vehicle" | "modifications";
  createdAt: string;
  dataVersion: string;
  lines: CartLine[];
  details: string;
  fingerprint: string;
}

export interface CatalogIndex extends Omit<Catalog, "trees"> {
  availability: Record<string, Record<string, boolean>>;
}
export interface CountryPayload {
  ownedOnlyVehicles?: import("./owned-only-vehicles").OwnedOnlyEntry[];
  datamine?: import("./catalog-version").DatamineVersion;
  previewVehicles?: import("./datamine-vehicle-preview").DataminePreviewVehicle[];
  schemaVersion: 2;
  country: string;
  checkedAt: string;
  sources?: Catalog["sources"];
  trees: Record<string, Tree | null>;
  modifications: Modifications;
  lineupCodes: Record<string, string>;
}
export interface DataManifest {
  schemaVersion: 4;
  countries: Record<string, import("./data-loader").DataFile>;
}
