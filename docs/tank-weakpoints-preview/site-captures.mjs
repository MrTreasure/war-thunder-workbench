import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export const captureAssetBase = "https://render.mrtreasure.cc/war-thunder-trees/assets/";
export const captureDigest = /^[a-f0-9]{64}$/;
export const captureRoles = { "neutral-exterior": "exterior", distribution: "distribution" };
const label = (value) => typeof value === "string" && value.length > 0 && value.length <= 180;
export const captureFile = (id, role, sha256, view = "front") => {
  if (!["front", "oblique"].includes(view)) throw Error(`Invalid capture view: ${view}`);
  return `weakpoints-${id}-${captureRoles[role]}${view === "front" ? "" : "-oblique"}.${sha256.slice(0, 16)}.webp`;
};

// Views share the portrait's field and conditions; they cannot override either.
export function capturePortraitViews(id, portrait) {
  if (portrait.views === undefined) return undefined;
  if (!Array.isArray(portrait.views) || portrait.views.length !== 2 ||
      portrait.views[0]?.view !== "front" || portrait.views[1]?.view !== "oblique")
    throw Error(`Invalid capture views for ${id}`);
  for (const item of portrait.views) {
    if (Object.keys(item).some(key => !["view", "image", "sha256", "bytes", "width", "height"].includes(key)) ||
        !captureDigest.test(item.sha256) ||
        item.image !== `assets/${captureFile(id, portrait.role, item.sha256, item.view)}` ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > 2_000_000 ||
        item.width !== 1536 || item.height !== 1152)
      throw Error(`Invalid ${item.view} capture for ${id}`);
  }
  const front = portrait.views[0];
  if (["sha256", "bytes", "width", "height"].some(key => front[key] !== portrait[key]))
    throw Error(`Front capture differs from primary fields for ${id}`);
  return portrait.views;
}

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
    const images = capturePortraitViews(id, portrait);
    if (images) view.views = images.map(item => ({ ...item, image: new URL(item.image.slice("assets/".length), captureAssetBase).href }));
    if (role === "distribution") {
      const { attacker, ammo, wikiUrl } = portrait;
      if (!captureDigest.test(portrait.samplesSha256) || !label(attacker) ||
          !label(ammo?.name) || !label(ammo?.type) ||
          !Number.isFinite(ammo?.penetrationMm) || ammo.penetrationMm < 0 ||
          !Number.isFinite(ammo?.distanceM) || ammo.distanceM < 0 ||
          !/^https:\/\/wiki\.warthunder\.com\/unit\/[a-z0-9_]+$/i.test(wikiUrl))
        throw Error(`Invalid captured test conditions for ${id}`);
      if (images && (portrait.scope !== "armor" || portrait.sourceRecord?.sampling?.criterion !== "armor" ||
          portrait.sourceRecord?.sampling?.projection !== "fixed-frontal" ||
          !captureDigest.test(portrait.sourceRecord?.datasetSHA256) ||
          portrait.sourceRecord?.imageSHA256 !== portrait.samplesSha256))
        throw Error(`Invalid armor sampling provenance for ${id}`);
      if (images) view.scope = "armor";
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
