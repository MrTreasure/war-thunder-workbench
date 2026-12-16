/** Rebuild duplicated foreign display labels from their exact recorded game entry. */
export function normalizeDisplayNames(localization) {
  for (const section of ["vehicles", "modifications"]) {
    for (const proof of Object.values(localization[section] || {})) {
      const entry = localization.entries?.[proof.entry];
      if (!entry) continue;
      for (const [field, rawField] of [
        ["nameRu", "russianRaw"],
        ["nameJa", "japaneseRaw"],
      ]) {
        if (typeof entry[rawField] !== "string") continue;
        let name = entry[rawField];
        for (const value of proof.parameters || []) name = name.replace("%s", value);
        name = name.replace(/[\u200b\ufeff]/gu, "").trim();
        proof[field] = name && !/%s|\{/u.test(name) ? name : null;
      }
    }
  }
  return localization;
}
