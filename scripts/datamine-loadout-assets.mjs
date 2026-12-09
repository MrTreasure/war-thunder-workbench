import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheRoot, normalizePath, readSource, pool } from "./datamine-loadout-source.mjs";
export function weaponReferences(flightmodels) {
  const paths = new Set();
  function visit(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, v] of Object.entries(value)) {
      if (key === "blk" && typeof v === "string" && /^gamedata\/weapons\//iu.test(v))
        paths.add(normalizePath(v));
      else if (v && typeof v === "object") visit(v);
    }
  }
  for (const f of flightmodels) {
    visit(f?.WeaponSlots);
    visit(f?.commonWeapons);
    visit(f?.Weapon);
  }
  return [...paths].sort();
}
export async function acquireWeapons(flightmodels, offline = true) {
  const paths = weaponReferences(flightmodels);
  console.log(`weapon configuration references: ${paths.length}`);
  const assets = await pool(
    paths,
    async (path, i) => {
      const r = await readSource(path, { offline });
      if (i % 250 === 0) console.log(`weapons ${i}/${paths.length}`);
      return r;
    },
    8,
  );
  return new Map(paths.map((path, i) => [path, assets[i]]));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(cacheRoot, "aces.vromfs.bin_u/gamedata/flightmodels");
  const models = [];
  for (const file of await readdir(dir))
    if (file.endsWith(".blkx")) models.push(JSON.parse(await readFile(resolve(dir, file), "utf8")));
  const result = await acquireWeapons(models, true);
  console.log(
    JSON.stringify(
      {
        references: result.size,
        read: [...result.values()].filter((v) => v.proof).length,
        failures: [...result].filter(([, v]) => v.error).map(([path, v]) => ({ path, ...v })),
      },
      null,
      2,
    ),
  );
}
