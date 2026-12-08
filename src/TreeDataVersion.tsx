import { catalogVersion } from "./catalog-version";
import type { CountryPayload } from "./models";

export function TreeDataVersion({ payload }: { payload: CountryPayload | null }) {
  const source = catalogVersion(payload);
  return (
    <span className="tree-source">
      {source
        ? `解包版本 · ${source.version}`
        : payload
          ? "解包版本待确认"
          : "选择国家后显示解包版本"}
      {source && (
        <a
          href={`https://github.com/gszabi99/War-Thunder-Datamine/tree/${source.commit}`}
          title={source.commit}
          target="_blank"
          rel="noreferrer"
        >
          解包来源 {source.commit.slice(0, 7)} ↗
        </a>
      )}
    </span>
  );
}
