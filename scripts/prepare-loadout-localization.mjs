/** Display names only. Never changes source names, option IDs or saved loadouts. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const read = async (name) => JSON.parse(await readFile(resolve(root, "data", name), "utf8"));
const facts = await read("generated/datamine-equipment-facts.json");
const details = await read("vehicle-details.json");
const clean = (text) =>
  text
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/gu, "")
    .replace(/\\t|\s+/gu, " ")
    .trim();
const key = (text) =>
  clean(text)
    .replace(/^\d+\s*×\s*/, "")
    .toLowerCase();
const wanted = new Set(
  Object.values(details.vehicles).flatMap((vehicle) =>
    (vehicle.loadouts?.compatibility || []).map((option) => key(option.name)),
  ),
);
for (const equipment of Object.values(facts.equipment))
  if (equipment.names.en) wanted.add(key(equipment.names.en));
const grouped = new Map();
for (const [id, entry] of Object.entries(facts.localization.weaponry)) {
  if (!entry.names.en || !entry.names.zh || !wanted.has(key(entry.names.en))) continue;
  const names = Object.fromEntries(
    Object.entries(entry.names).map(([locale, name]) => [
      locale === "zh" ? "zh-CN" : locale,
      name ? clean(name) : null,
    ]),
  );
  const nameKey = key(entry.names.en);
  const rows = grouped.get(nameKey) || [];
  rows.push({ key: id, names, sourcePath: entry.sourcePath, row: entry.row });
  grouped.set(nameKey, rows);
}
const names = {},
  unresolved = [],
  sources = {};
for (const [nameKey, rows] of [...grouped].sort(([a], [b]) => a.localeCompare(b, "en"))) {
  if (new Set(rows.map((row) => JSON.stringify(row.names))).size !== 1) {
    unresolved.push({
      name: nameKey,
      reason: "ambiguous-localized-name",
      keys: rows.map((row) => row.key),
    });
    continue;
  }
  const row = rows[0];
  names[nameKey] = { ...row, keys: rows.map((row) => row.key) };
  sources[row.sourcePath] = facts.sources[row.sourcePath];
}
const output = {
  schemaVersion: 1,
  commit: facts.commit,
  gameVersion: facts.gameVersion,
  sources,
  names,
  unresolved,
};
await writeFile(resolve(root, "data/loadout-localization.json"), JSON.stringify(output) + "\n");
console.log(
  `Game display names: ${Object.keys(names).length}; ambiguous names retained unchanged: ${unresolved.length}`,
);
