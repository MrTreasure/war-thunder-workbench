/** Manifest provenance grows independently of the individual country payloads. */
export const catalogManifestMaxBytes = 256 * 1024;
export const isCatalogManifestSize = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= catalogManifestMaxBytes;
