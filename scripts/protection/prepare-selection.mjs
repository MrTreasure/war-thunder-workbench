import { readFile, writeFile } from "node:fs/promises";
const root = new URL("../../", import.meta.url);
const read = async (name) => JSON.parse(await readFile(new URL(`data/${name}.json`, root), "utf8"));
const [weakpoints, details, display] = await Promise.all([
  read("tank-weakpoints-samples"), read("vehicle-details"), read("ground-combat-display"),
]);
const vehicles = weakpoints.models.map((model) => {
  const combat = details.vehicles[model.id]?.performance?.groundCombat;
  return {
    id: model.id, name: model.name, country: model.country,
    source: combat?.source ?? null, checkedAt: combat?.checkedAt ?? null,
    shells: (combat?.weapons ?? []).flatMap((weapon) => (weapon.shells ?? []).map((shell) => ({
      id: `${weapon.id}:${shell.id}`, name: shell.name,
      type: display.shellTypes[shell.type] ?? "弹种待核对",
      weapon: weapon.name, imageUrl: shell.imageUrl ?? null,
      engineId: model.id === "germ_leopard_2a4" && weapon.id === "weapon-1"
        && ["DM13", "DM23"].includes(shell.name) ? `120mm_${shell.name.toLowerCase()}` : null,
    }))),
  };
});
await writeFile(new URL("data/protection-attackers.json", root), JSON.stringify({
  schema: 1, source: "tank-weakpoints-samples.json + vehicle-details.json",
  countries: weakpoints.countries.map(({ id, name }) => ({ id, name })), vehicles,
}, null, 2) + "\n");
console.log(`Protection selection: ${vehicles.length} weakpoint vehicles`);
