import { createHash } from "node:crypto";
import { readFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";

const sha = (body) => createHash("sha256").update(body).digest("hex");
const digest = /^[a-f0-9]{64}$/;
const vehicleId = /^[a-z0-9_]+$/;
const renderBase = "https://render.mrtreasure.cc/war-thunder-trees/assets/";

export async function stageGameCaptures(project, directory, assets) {
  const [registry, samples] = await Promise.all(["weakpoint-game-captures.json", "tank-weakpoints-samples.json"]
    .map(async (name) => JSON.parse(await readFile(resolve(project, "data", name), "utf8"))));
  if (registry.schema !== 1 || !Array.isArray(registry.captures)) throw Error("Invalid game capture registry");
  const models = new Set(samples.models.map((model) => model.id));
  const views = Object.create(null), supportFiles = [];
  for (const { vehicleId: id, source, display, conditions } of registry.captures) {
    const file = `weakpoints-${id}-game-frontal.${display.sha256.slice(0, 16)}.webp`;
    if (!vehicleId.test(id) || !models.has(id) || Object.hasOwn(views, id) ||
        source.kind !== "user-confirmed-game-capture" || !digest.test(source.sha256) ||
        !Number.isSafeInteger(source.bytes) || source.bytes < 1 || !digest.test(display.sha256) ||
        display.file !== file || !Number.isInteger(display.bytes) || display.bytes < 1 || display.bytes > 2_000_000 ||
        ![display.width, display.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
        !vehicleId.test(conditions.attackerId) || conditions.angle !== "frontal" ||
        !Number.isInteger(conditions.distanceM) || conditions.distanceM < 0 ||
        ![conditions.attacker, conditions.shell, conditions.shellType].every((label) => typeof label === "string" && label.trim()))
      throw Error(`Invalid game capture for ${id}`);
    const original = await readFile(resolve(directory, "source", `${id}.png`));
    const path = resolve(directory, "assets", file), body = await readFile(path);
    if (original.length !== source.bytes || sha(original) !== source.sha256 || body.length !== display.bytes ||
        sha(body) !== display.sha256 || body.toString("ascii", 0, 4) !== "RIFF" || body.toString("ascii", 8, 12) !== "WEBP")
      throw Error(`Game capture integrity failure for ${id}`);
    await copyFile(path, resolve(assets, file));
    views[id] = { kind: "game-capture", image: new URL(file, renderBase).href, width: display.width, height: display.height,
      attacker: { name: conditions.attacker }, ammo: { name: conditions.shell, type: conditions.shellType, distanceM: conditions.distanceM } };
    supportFiles.push({ file, bytes: body.length, sha256: display.sha256, kind: "game-protection-capture" });
  }
  return { views, supportFiles };
}
