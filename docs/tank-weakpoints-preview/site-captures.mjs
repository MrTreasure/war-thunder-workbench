import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export const captureAssetBase = "https://render.mrtreasure.cc/war-thunder-trees/assets/";
export const captureDigest = /^[a-f0-9]{64}$/;
export const captureRoles = { "neutral-exterior": "exterior", distribution: "distribution" };
const label = (value) => typeof value === "string" && value.length > 0 && value.length <= 180;
export const captureFile = (id, role, sha256) =>
  `weakpoints-${id}-${captureRoles[role]}.${sha256.slice(0, 16)}.webp`;

export async function siteCaptureRoster(project) {
  const [catalog, verified] = await Promise.all(
    ["tank-weakpoints-samples.json", "weakpoint-game-captures.json"].map(async (name) =>
      JSON.parse(await readFile(resolve(project, "data", name), "utf8")),
    ),
  );
  return {
    targets: new Set(catalog.models.map(({ id }) => id)),
    verified: new Map(verified.captures.map((entry) => [entry.vehicleId, entry])),
  };
}

export async function siteCaptureViews(project) {
  const path = resolve(project, "data/weakpoint-site-captures.json");
  // Before the first full capture, the supplementary preview remains usable.
  const [registry, { targets, verified }] = await Promise.all([
    readFile(path, "utf8").then(JSON.parse).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    }),
    siteCaptureRoster(project),
  ]);
  if (!registry) return {};
  if (registry.schema !== 1 || Object.keys(registry.portraits).length + verified.size !== targets.size)
    throw Error("Site captures do not cover the complete weakpoint roster");
  const views = Object.create(null);
  for (const [id, portrait] of Object.entries(registry.portraits)) {
    const { role, sha256, bytes, width, height, marked } = portrait;
    if (!targets.has(id) || verified.has(id) || !Object.hasOwn(captureRoles, role) ||
        !captureDigest.test(sha256) || portrait.file !== captureFile(id, role, sha256) ||
        !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 2_000_000 ||
        ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) ||
        !Number.isSafeInteger(marked) || marked < 0 ||
        (role === "neutral-exterior" && (marked !== 0 || portrait.samplesSha256 !== null)))
      throw Error(`Invalid site capture for ${id}`);
    const view = { kind: role, image: new URL(portrait.file, captureAssetBase).href, width, height, marked };
    if (role === "distribution") {
      const { attacker, ammo, wikiUrl } = portrait;
      if (!captureDigest.test(portrait.samplesSha256) || !label(attacker) ||
          !label(ammo?.name) || !label(ammo?.type) ||
          !Number.isFinite(ammo?.penetrationMm) || ammo.penetrationMm < 0 ||
          !Number.isFinite(ammo?.distanceM) || ammo.distanceM < 0 ||
          !/^https:\/\/wiki\.warthunder\.com\/unit\/[a-z0-9_]+$/i.test(wikiUrl))
        throw Error(`Invalid captured test conditions for ${id}`);
      view.attacker = { name: attacker, source: wikiUrl };
      view.ammo = ammo;
    }
    views[id] = view;
  }
  for (const [id, { display, conditions }] of verified) {
    views[id] = {
      kind: "game-capture",
      image: new URL(display.file, captureAssetBase).href,
      width: display.width, height: display.height,
      attacker: { name: conditions.attacker },
      ammo: { name: conditions.shell, type: conditions.shellType, distanceM: conditions.distanceM },
    };
  }
  return views;
}
