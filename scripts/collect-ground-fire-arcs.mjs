/** Read only local, immutable Git blobs in bounded batches. No downloads or raw cache. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { git, fullSha, repository } from "./datamine-git-source.mjs";
import { readFactSource } from "./datamine-facts-git.mjs";
import { parseGroundFireArcs } from "./ground-fire-arcs.mjs";
const root = resolve(import.meta.dirname, "..");
const prefix = "aces.vromfs.bin_u/gamedata/units/tankmodels/";
const sha = (body) => createHash("sha256").update(body).digest("hex");
export async function collectGroundFireArcs({
  repositoryPath,
  commit,
  vehicleIds,
  verifiedCommit,
}) {
  fullSha(commit);
  const version = await readFactSource({ repositoryPath, commit, path: "version" });
  const gameVersion = version.body.toString("utf8").trim();
  assert(/^\d+\.\d+\.\d+\.\d+$/u.test(gameVersion), "Invalid source version");
  const checkedAt = new Date().toISOString();
  // Asking ls-tree for sizes (-l) opens packed blobs even for unchanged models.
  async function inventory(pin) {
    const body = await git(["ls-tree", "-rz", fullSha(pin), "--", prefix], { cwd: repositoryPath });
    const entries = new Map();
    for (const line of body.toString("utf8").split("\0").filter(Boolean)) {
      const m = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/u.exec(line);
      if (!m || !m[3].startsWith(prefix) || m[3].slice(prefix.length).includes("/")) continue;
      entries.set(m[3], { path: m[3], oid: m[2] });
    }
    return entries;
  }
  const entries = await inventory(commit);
  const prior = verifiedCommit ? await inventory(verifiedCommit) : null;
  const ids = [...new Set(vehicleIds)].sort();
  assert(
    ids.every((id) => /^[a-zA-Z0-9_-]+$/u.test(id)),
    "Invalid vehicle identity",
  );
  const vehicles = {},
    selected = [];
  let reused = 0;
  for (const id of ids) {
    const sourcePath = `${prefix}${id}.blkx`,
      entry = entries.get(sourcePath);
    // Only the model itself is parsed. Keep its original evidence in the
    // canonical file, never attribute an earlier read to the current commit.
    if (entry && prior?.get(sourcePath)?.oid === entry.oid) {
      reused++;
      continue;
    }
    if (entry) selected.push({ ...entry, id });
    else
      vehicles[id] = {
        vehicleId: id,
        status: "source_absent",
        baseStatus: "source_absent",
        expectedSourcePath: sourcePath,
        source: null,
        weapons: [],
        variants: [],
      };
  }
  for (let i = 0; i < selected.length; i += 48) {
    const batch = selected.slice(i, i + 48);
    const buffer = await git(["cat-file", "--batch"], {
      cwd: repositoryPath,
      input: batch.map((e) => e.oid).join("\n") + "\n",
      limit: 128 * 1024 * 1024,
    });
    let cursor = 0;
    for (const entry of batch) {
      const end = buffer.indexOf(10, cursor);
      assert(end >= 0, "Missing batch header");
      const header = buffer.subarray(cursor, end).toString().split(" ");
      const bytes = Number(header[2]);
      assert(header.length === 3 && header[0] === entry.oid && header[1] === "blob");
      assert(Number.isSafeInteger(bytes) && bytes > 0 && bytes < buffer.length - end);
      cursor = end + 1;
      const body = buffer.subarray(cursor, cursor + bytes);
      cursor += bytes;
      assert.equal(buffer[cursor++], 10, "Missing batch terminator");
      const blob = createHash("sha1")
        .update(`blob ${body.length}`)
        .update(Buffer.from([0]))
        .update(body)
        .digest("hex");
      assert.equal(blob, entry.oid, "Source blob mismatch");
      const source = {
        path: entry.path,
        url: `https://github.com/${repository}/blob/${commit}/${entry.path}`,
        bytes: body.length,
        sha256: sha(body),
        gitBlobSha1: blob,
        checkedAt,
      };
      vehicles[entry.id] = parseGroundFireArcs(entry.id, JSON.parse(body), source);
    }
    assert.equal(cursor, buffer.length, "Unexpected batch bytes");
  }
  const records = Object.values(vehicles);
  return {
    schemaVersion: 1,
    status: "ready",
    sourceKind: "datamine",
    repository,
    commit,
    gameVersion,
    checkedAt,
    versionSource: version.provenance,
    angleUnit: "degrees",
    coordinateBasis: "source-node-local",
    runtimeComposition: "not-resolved",
    vehicles,
    coverage: {
      vehicles: records.length,
      reused,
      available: records.filter((r) => r.status === "available").length,
      sourceAbsent: records.filter((r) => r.status === "source_absent").length,
      notProvided: records.filter((r) => r.status === "not_provided").length,
      withDirectionalLimits: records.filter((r) => r.weapons.some((w) => w.limitsTable.length))
        .length,
    },
  };
}
export function groundVehicleIds(trees, preview) {
  const ids = [];
  for (const tree of Object.values(trees.trees?.ground || {}))
    for (const rank of tree?.ranks || [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) ids.push(unit.id);
  for (const row of preview.vehicles || [])
    if (row.category === "ground" && !row.removedFromGame) ids.push(row.unit.id);
  return ids;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    options = {};
  for (let i = 0; i < args.length; i += 2) {
    assert(
      ["--repository", "--commit", "--output"].includes(args[i]) && args[i + 1],
      "Invalid collector arguments",
    );
    options[args[i].slice(2)] = args[i + 1];
  }
  const repositoryPath = options.repository || process.env.WT_DATAMINE_REPOSITORY;
  assert(repositoryPath, "Provide --repository or WT_DATAMINE_REPOSITORY");
  const trees = JSON.parse(await readFile(resolve(root, "data/trees.json"), "utf8"));
  const preview = JSON.parse(
    await readFile(resolve(root, "data/datamine-vehicle-preview.json"), "utf8"),
  );
  const output = await collectGroundFireArcs({
    repositoryPath,
    commit: options.commit,
    vehicleIds: groundVehicleIds(trees, preview),
    verifiedCommit: process.env.WT_FIRE_ARCS_VERIFIED_COMMIT,
  });
  const target = resolve(
    options.output || resolve(root, "data/generated/ground-fire-arcs.candidate.json"),
  );
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target + ".next", JSON.stringify(output) + "\n");
  await rename(target + ".next", target);
  console.log(JSON.stringify(output.coverage));
}
