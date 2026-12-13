import { catalogVersion } from "./catalog-version";
import type { CountryPayload } from "./models";

export function TreeDataVersion({ payload }: { payload: CountryPayload | null }) {
  const source = catalogVersion(payload);
  return source ? <span className="tree-source">v{source.version}</span> : null;
}
