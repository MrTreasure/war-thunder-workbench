/** Validate the completed browser capture batch before the existing Render asset release. */
import { createHash } from "node:crypto";
import { writeFile, readFile, rename, mkdir, lstat, link, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureDigest, captureFile, captureRoles, capturePortraitViews, siteCaptureRoster, siteCaptureViews,
} from "../docs/tank-weakpoints-preview/site-captures.mjs";

export async function stageWeakpointRecaptures({ mode, input, gameProof, stageDirectory,
  project = fileURLToPath(new URL("../", import.meta.url)) }) {
  if (!input || !gameProof || !(mode === "--prepare" || (mode === "--stage" && stageDirectory)))
    throw Error("Usage: stage-weakpoint-recaptures.mjs --prepare|--stage <capture-dir> <verified-game-dir> [static-assets-dir]");
  const manifestFile = resolve(project, "data/weakpoint-site-captures.json");
  const { targets, verified } = await siteCaptureRoster(project);
  const source = JSON.parse(await readFile(resolve(input, "manifest.json"), "utf8"));
  if (Object.keys(source.failures).length || Object.keys(source.portraits).length + verified.size !== targets.size)
    throw Error("Capture batch must complete without missing or failed vehicles");
  const sha = (body) => createHash("sha256").update(body).digest("hex");
  const paths = new Map();
  function webpSize(body) {
    if (body.length < 30 || body.toString("ascii", 0, 4) !== "RIFF" ||
        body.readUInt32LE(4) + 8 !== body.length || body.toString("ascii", 8, 12) !== "WEBP")
      throw Error("Invalid WebP container");
    switch (body.toString("ascii", 12, 16)) {
      case "VP8X": return [1 + body.readUIntLE(24, 3), 1 + body.readUIntLE(27, 3)];
      case "VP8L": {
        if (body[20] !== 0x2f) break;
        const size = body.readUInt32LE(21);
        return [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
      }
      case "VP8 ":
        if (body.readUIntBE(23, 3) === 0x9d012a)
          return [body.readUInt16LE(26) & 0x3fff, body.readUInt16LE(28) & 0x3fff];
    }
    throw Error("Invalid WebP image header");
  }
  async function verifyImage(path, file, expected) {
    const body = await readFile(path);
    if (!(await lstat(path)).isFile() || body.length !== expected.bytes || body.length > 2_000_000 ||
        sha(body) !== expected.sha256) throw Error(`Capture bytes differ: ${file}`);
    const [width, height] = webpSize(body);
    paths.set(file, { body, sha256: expected.sha256 });
    return { width, height };
  }
  const portraits = {};
  for (const id of [...targets].sort()) {
    if (verified.has(id)) {
      const { source: original, display } = verified.get(id);
      const png = await readFile(resolve(gameProof, "source", `${id}.png`));
      if (sha(png) !== original.sha256 || png.length !== original.bytes)
        throw Error(`Original capture differs: ${id}`);
      const size = await verifyImage(resolve(gameProof, "assets", display.file), display.file, display);
      if (size.width !== display.width || size.height !== display.height)
        throw Error(`Original capture dimensions differ: ${id}`);
      if (Object.hasOwn(source.portraits, id)) throw Error(`Recapture replaces game evidence: ${id}`);
      continue;
    }
    const item = source.portraits[id];
    if (item?.vehicleId !== id || !Object.hasOwn(captureRoles, item.role) ||
        !captureDigest.test(item.sha256) || item.renderer !== "current-native-materials-and-lighting")
      throw Error(`Missing or invalid capture: ${id}`);
    if (item.views !== undefined && (typeof source.version !== "string" || !source.version.length ||
        item.captureVersion !== source.version))
      throw Error(`Capture version differs from batch: ${id}`);
    const { role, sha256, bytes, samplesSha256, marked } = item;
    const file = captureFile(id, role, sha256);
    if (item.image !== `assets/${file}` || !Number.isInteger(marked) || marked < 0)
      throw Error(`Capture identity differs: ${id}`);
    const size = await verifyImage(resolve(input, item.image), file, item);
    if (size.width !== 1536 || size.height !== 1152) throw Error(`Unexpected capture dimensions: ${id}`);
    portraits[id] = { role, file, sha256, bytes, ...size, samplesSha256, marked };
    const images = capturePortraitViews(id, item);
    if (images) {
      for (const image of images) {
        const viewFile = captureFile(id, role, image.sha256, image.view);
        const actual = await verifyImage(resolve(input, image.image), viewFile, image);
        if (actual.width !== image.width || actual.height !== image.height)
          throw Error(`Capture view dimensions differ: ${id}/${image.view}`);
      }
      portraits[id].views = images;
    }
    if (role === "distribution") {
      const { attacker, ammo, ammoSource, imageSHA256 } = item.sourceRecord ?? {};
      if (imageSHA256 !== samplesSha256 || !captureDigest.test(imageSHA256) || !attacker || !ammo)
        throw Error(`Capture sample identity differs: ${id}`);
      if (images && (item.sourceRecord.sampling?.criterion !== "armor" ||
          (item.sourceRecord.sampling.projection !== undefined && item.sourceRecord.sampling.projection !== "fixed-frontal") ||
          !captureDigest.test(item.sourceRecord.datasetSHA256)))
        throw Error(`Capture armor sampling provenance differs: ${id}`);
      if (images) {
        // Full field provenance stays in the private batch manifest.
        portraits[id].scope = "armor";
        portraits[id].sourceRecord = {
          datasetSHA256: item.sourceRecord.datasetSHA256, imageSHA256,
          sampling: { criterion: "armor", projection: "fixed-frontal" },
        };
      }
      const { name, type, distanceM, penetrationMm } = ammo;
      Object.assign(portraits[id], { attacker: attacker.name, ammo: { name, type, distanceM, penetrationMm }, wikiUrl: ammoSource?.wikiUrl ?? attacker.source });
    } else if (samplesSha256 !== null || item.sourceRecord !== null || marked !== 0) {
      throw Error(`Exterior cannot contain protection distribution data: ${id}`);
    }
  }
  const canonical = JSON.stringify({ schema: 1, encoding: { encoder: "browser-webp", quality: 0.91 }, portraits }, null, 2) + "\n";
  if (mode === "--prepare") {
    const pending = `${manifestFile}.${process.pid}.next`;
    await writeFile(pending, canonical, { flag: "wx" });
    await rename(pending, manifestFile);
  } else if (canonical !== await readFile(manifestFile, "utf8")) {
    throw Error("Stage input differs from the committed site capture registry");
  }
  const views = await siteCaptureViews(project);
  if (Object.keys(views).length !== targets.size) throw Error("Site view coverage differs");
  if (mode === "--stage") {
    await mkdir(stageDirectory, { recursive: true });
    for (const [file, { body, sha256 }] of paths) {
      const destination = resolve(stageDirectory, file);
      try {
        if (sha(await readFile(destination)) !== sha256) throw Error(`Immutable file collision: ${file}`);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const temporary = resolve(stageDirectory, `.${file}.${process.pid}.next`);
        await writeFile(temporary, body, { flag: "wx" });
        try {
          await link(temporary, destination);
        } catch (failure) {
          if (failure.code !== "EEXIST" || sha(await readFile(destination)) !== sha256) throw failure;
        } finally {
          await unlink(temporary);
        }
      }
    }
  }
  return { mode, captures: paths.size, generated: Object.keys(portraits).length,
    distributed: Object.values(portraits).filter((item) => item.role === "distribution").length,
    totalBytes: [...paths.values()].reduce((n, entry) => n + entry.body.length, 0) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, input, gameProof, stageDirectory] = process.argv.slice(2);
  console.log(JSON.stringify(await stageWeakpointRecaptures({ mode, input, gameProof, stageDirectory })));
}
