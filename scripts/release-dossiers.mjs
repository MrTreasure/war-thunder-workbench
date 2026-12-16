import labels from "../data/release-loadout-labels.json" with { type: "json" };
import parts from "../data/release-modification-names.json" with { type: "json" };
import ui from "../data/workbench-ui-assets.json" with { type: "json" };
const normalize = (s) => s.normalize("NFKC").replaceAll("\u200b", "").trim().toLowerCase();
const clean = (s) =>
  s
    .normalize("NFKC")
    .replace(/^\s*\d+\s*×\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

// Keep the published country schema. Reuse a catalog entry only on an exact,
// unambiguous UI identity; never copy another vehicle's layout or unlocks.
export function releaseDossiers(details) {
  const lookup = new Map();
  for (const { loadouts: d } of Object.values(details.vehicles)) {
    if (d?.status !== "available") continue;
    for (const row of [...d.compatibility, ...d.presets.flatMap((p) => p.items)]) {
      const key = (row.weaponId || row.source || "") + ":" + clean(row.name).toLowerCase();
      const old = lookup.get(key);
      if (old === null) continue;
      if (
        old?.parameters?.length &&
        row.parameters?.length &&
        JSON.stringify(old.parameters) !== JSON.stringify(row.parameters)
      )
        lookup.set(key, null);
      else if (!old || !old.parameters?.length) lookup.set(key, row);
    }
  }
  return (unit, units) => {
    const parameters = unit.datamineParameters;
    if (!parameters) return;
    const cost = parameters.sources.find((s) => s.path === "char.vromfs.bin_u/config/wpcost.blkx");
    const reference = (source) => ({
      schemaVersion: 1,
      vehicleId: unit.id,
      parserVersion: "client-catalog-v1",
      status: "available",
      source: source.url,
      htmlSha256: source.sha256,
      checkedAt: source.checkedAt,
      sourceKind: "datamine",
    });
    const facts = (unit.wikiDetails ??= {});
    if (unit.side === "research" && Number.isSafeInteger(unit.release.silverCost) && cost)
      facts.purchase ??= {
        currency: "SL",
        amount: unit.release.silverCost,
        source: cost.url,
        checkedAt: cost.checkedAt,
        sha256: cost.sha256,
      };
    const field = unit.datamineConfig?.fields.modifications;
    if (field?.present && field.value && cost && !units[unit.id]) {
      const items = Object.entries(field.value)
        .flatMap(([id, v]) => {
          const name = parts.names[id];
          if (
            !name ||
            !Number.isSafeInteger(v.tier) ||
            v.tier < 1 ||
            !Number.isSafeInteger(v.reqExp) ||
            v.reqExp < 0
          )
            return [];
          return [{ id, ...name, tier: v.tier, rp: v.reqExp }];
        })
        .sort((a, b) => a.tier - b.tier);
      if (items.length)
        units[unit.id] = {
          unitId: unit.id,
          items,
          allUnlockedByDefault: unit.premium === true,
          totalRp: null,
          itemSumRp: items.reduce((sum, item) => sum + item.rp, 0),
          itemCostsComplete: false,
          status: "verified",
          source: cost.url,
          checkedAt: cost.checkedAt,
          sha256: cost.sha256,
        };
    }
    const base = reference(parameters.sources[0]);
    const properties = parameters.values.map((r) => ({
      id: r.pointer,
      label: r.label,
      value:
        typeof r.value === "boolean"
          ? r.value
            ? "有"
            : "无"
          : [r.value, r.unit].filter(Boolean).join(" "),
    }));
    facts.performance ??= {
      ...base,
      status: "not_provided",
      metrics: [],
      equipment: { ...base, properties, features: [], optics: [] },
    };
    const aircraft = unit.datamineAircraft;
    if (!aircraft || facts.loadouts || !aircraft.hardpoints.length) return;
    const options = new Map(),
      hardpoints = [];
    for (const point of aircraft.hardpoints) {
      const id = String(point.index);
      for (const text of point.options) {
        if (!text || text.includes("_") || text.includes(" + ")) continue;
        const k = normalize(text),
          meta = labels.names[k];
        const item = meta?.catalogKey ? lookup.get(meta.catalogKey) : null;
        const name = item ? clean(item.name) : meta?.english || text.trim();
        if (!name || /[{}]/.test(name)) continue;
        const entry = options.get(k) ?? {
          optionId: k,
          name,
          weaponId: item?.weaponId ?? null,
          source: item?.source ?? aircraft.source.url,
          imageUrl: item?.imageUrl || meta?.imageUrl || ui.icons.loadout.url,
          weightKg: null,
          count: null,
          parameters: item?.parameters ?? [],
          stations: [],
        };
        if (!entry.stations.some((s) => s.hardpointId === id))
          entry.stations.push({ hardpointId: id, count: null });
        options.set(k, entry);
      }
      if ([...options.values()].some((row) => row.stations.some((s) => s.hardpointId === id)))
        hardpoints.push({ id, label: String(point.label ?? point.index), side: null });
    }
    if (options.size)
      facts.loadouts = {
        ...reference(aircraft.source),
        hardpoints,
        compatibility: [...options.values()],
        presets: [],
        limits: aircraft.parameters.map((p) => ({
          id: p.key,
          label: p.label,
          value: p.value,
          unit: p.unit,
        })),
        constraintNotes: ["仅收录客户端明确列出的选项，组合与解锁条件未核对。"],
      };
  };
}
