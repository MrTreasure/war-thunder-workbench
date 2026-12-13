import assets from "../data/battle-booster-assets.json";

type Booster = { rpPercent: number; slPercent: number; personal: boolean };
export function battleBoosters(ids: readonly string[]) {
  const definitions = assets.boosters as Record<string, Booster>;
  return ids.flatMap((id) => {
    if (!Object.hasOwn(definitions, id)) return [];
    const definition = definitions[id];
    const labels = [
      definition.rpPercent > 0 ? `研发点 +${definition.rpPercent}%` : "",
      definition.slPercent > 0 ? `银狮 +${definition.slPercent}%` : "",
    ].filter(Boolean);
    const kind =
      definition.rpPercent > 0 && definition.slPercent > 0
        ? "both"
        : definition.rpPercent > 0
          ? "rp"
          : "sl";
    return [
      {
        id,
        ...definition,
        label: labels.join(" · "),
        baseIcon: assets.icons[definition.personal ? "personal" : "team"].url,
        effectIcon: assets.icons[kind].url,
        kind,
      },
    ];
  });
}
