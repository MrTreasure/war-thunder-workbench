import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  COMMIT,
  GAME_VERSION,
  PARSER_VERSION,
  REPOSITORY,
  readSource,
  useRepository,
  sha256,
} from "./datamine-loadout-source.mjs";
import { legacyOptionKey, summarize, parseVehicle } from "./datamine-loadout-parser.mjs";
const args = process.argv.slice(2);
let repositoryPath = process.env.WT_DATAMINE_REPOSITORY;
const artifactOnly = args.includes("--artifact-only");
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--artifact-only") continue;
  if (args[i] !== "--repository" || !args[i + 1] || args[i + 1].startsWith("--"))
    throw new Error(
      "Usage: node scripts/datamine-loadout-check.mjs [--repository <Git repository>] [--artifact-only]",
    );
  repositoryPath = args[++i];
}
// Structural fixture: index, tier and order must never fabricate a display label or side.
const fixture = parseVehicle(
  "fixture",
  {},
  null,
  {
    data: {
      WeaponSlots: {
        WeaponSlot: {
          index: 42,
          tier: 7,
          order: 99,
          WeaponPreset: {
            name: "pod",
            Weapon: { blk: "gamedata/weapons/equipment/pod.blk" },
            BannedWeaponPreset: { slot: 8, preset: "x" },
            DependentWeaponPreset: { slot: 6, preset: "y" },
          },
        },
      },
    },
    proof: { path: "fm", url: "fm", sha256: "abc" },
  },
  new Map(),
  "cost",
);
assert.equal(fixture.hardpoints[0].slotId, 42);
assert.equal(fixture.hardpoints[0].displayNumber, null);
assert.equal(fixture.hardpoints[0].side, null);
assert.equal(fixture.hardpoints[0].options[0].weapons[0].count, null);
assert.equal(fixture.hardpoints[0].options[0].exclusions.length, 1);
assert.equal(fixture.hardpoints[0].options[0].dependencies.length, 1);
if (repositoryPath || artifactOnly) {
  if (repositoryPath) useRepository(repositoryPath);
  await checkCandidate();
} else
  console.log(
    "PASS: structural fixture; full candidate audit requires --repository or WT_DATAMINE_REPOSITORY.",
  );
async function checkCandidate() {
  const input = JSON.parse(await readFile("data/generated/datamine-loadout-facts.json", "utf8"));
  assert.equal(input.schemaVersion, 1);
  assert.equal(input.commit, COMMIT);
  assert.equal(input.gameVersion, GAME_VERSION);
  assert.equal(input.parserVersion, PARSER_VERSION);
  assert.equal(input.sourceKind, "datamine");
  let checkedSources = 0;
  const totalSources = Object.keys(input.sources).length;
  for (const [path, proof] of Object.entries(input.sources)) {
    assert.equal(proof.repository, REPOSITORY);
    assert.equal(proof.commit, COMMIT);
    assert.equal(proof.path, path);
    assert.equal(
      proof.url,
      `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${COMMIT}/${path}`,
    );
    assert.ok(Number.isFinite(Date.parse(proof.readAt)));
    assert.ok(Number.isFinite(Date.parse(proof.checkedAt)));
    assert.match(proof.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(proof.bytes) && proof.bytes > 0, path);
    assert.equal(proof.parserVersion, PARSER_VERSION);
    if (artifactOnly) {
      assert.equal(proof.sourceKind, "datamine-git");
      assert.equal(proof.verification, "git-object-blob");
      assert.match(proof.gitBlobSha1, /^[a-f0-9]{40}$/);
    } else {
      const { body, proof: actual } = await readSource(path);
      if (proof.gitBlobSha1) assert.equal(actual.gitBlobSha1, proof.gitBlobSha1, path);
      assert.equal(body.length, proof.bytes, path);
      assert.equal(sha256(body), proof.sha256, path);
    }
    if (++checkedSources % 1000 === 0)
      console.log(
        `Verified ${artifactOnly ? "artifact source proofs" : "Git sources"} ${checkedSources}/${totalSources}`,
      );
  }
  for (const [path, definition] of Object.entries(input.weaponDefinitions)) {
    assert.equal(definition.sourcePath, path);
    assert.equal(definition.sourceSha256, input.sources[path]?.sha256, path);
    assert.ok(definition.raw && typeof definition.raw === "object", path);
  }
  const original = JSON.parse(await readFile("data/vehicle-details.json", "utf8")).vehicles;
  let optionCount = 0;
  for (const [id, v] of Object.entries(input.vehicles)) {
    assert.equal(v.sourceKind, "datamine");
    assert.ok(!Object.hasOwn(v, "htmlSha256"));
    const proof = Object.values(input.sources).find((s) => s.url === v.source);
    assert.ok(proof, `${id} source`);
    assert.equal(v.sourceSha256, proof.sha256, id);
    for (const path of v.sources) assert.ok(input.sources[path], path);
    const ids = new Set();
    for (const p of v.hardpoints) {
      assert.equal(p.slotId, p.raw.index ?? null);
      assert.equal(p.displayNumber, p.raw.label ?? p.raw.number ?? null);
      assert.equal(p.side, ["left", "right", "center"].includes(p.raw.side) ? p.raw.side : null);
      for (const o of p.options) {
        assert.ok(!ids.has(o.id), `${id} duplicate option ${o.id}`);
        ids.add(o.id);
        assert.equal(
          o.id,
          `dm1:${id}:${p.slotId}:${o.raw.name}` +
            (o.identityConflict ? ":" + sha256(JSON.stringify(o.raw)).slice(0, 16) : ""),
        );
        for (const w of o.weapons)
          assert.equal(w.count, typeof w.raw.bullets === "number" ? w.raw.bullets : null);
        if (o.raw.DependentWeaponPreset)
          assert.ok(o.dependencies.some((r) => r.key === "DependentWeaponPreset"));
        if (o.raw.BannedWeaponPreset)
          assert.ok(o.exclusions.some((r) => r.key === "BannedWeaponPreset"));
        optionCount++;
      }
    }
    for (const o of v.legacy?.compatibility || [])
      assert.equal(
        o.identity,
        legacyOptionKey(original[id].loadouts.compatibility.find((x) => x.optionId === o.optionId)),
      );
    for (const m of v.migration.options) assert.deepEqual(m.verifiedTargets, []);
    for (const path of Object.keys(v.weaponFacts))
      assert.equal(v.weaponFacts[path].sourceSha256, input.sources[path].sha256);
  }
  const su = input.vehicles.su_25tm;
  assert.ok(su, "Su-39");
  const sixth = su.hardpoints.find((p) => p.slotId === 6);
  assert.deepEqual(sixth.options.map((o) => o.name).sort(), ["hod", "kopio_25"]);
  assert.equal(sixth.displayNumber, null);
  assert.equal(sixth.side, null);
  assert.ok(!sixth.options.some((o) => o.name.includes("mercury")));
  assert.equal(
    input.weaponDefinitions["aces.vromfs.bin_u/gamedata/weapons/equipment/su_hod_pod.blkx"].raw
      .payload.mass,
    265,
  );
  const mercuryOld = su.legacy.compatibility.find((o) => o.name === "Mercury targeting pod");
  assert.ok(mercuryOld);
  assert.deepEqual(
    su.migration.options.find((m) => m.legacyIdentity === mercuryOld.identity).candidateTargets,
    [],
  );
  const t = input.vehicles.su_25t;
  assert.ok(
    t.hardpoints.some((p) =>
      p.options.some((o) => o.weapons.some((w) => w.path?.endsWith("/ntps_mercury.blkx"))),
    ),
  );
  const mercuryT = t.legacy.compatibility.find((o) => o.name === "Mercury targeting pod");
  assert.ok(
    t.migration.options.find((m) => m.legacyIdentity === mercuryT.identity).candidateTargets
      .length > 0,
  );
  assert.deepEqual(input.summary, summarize(input.vehicles, input.unresolved, input.sources));
  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: artifactOnly ? "artifact-only" : "git-source-reread",
        sourceBytesReRead: !artifactOnly,
        checkedSources: Object.keys(input.sources).length,
        checkedVehicles: Object.keys(input.vehicles).length,
        checkedOptions: optionCount,
        coverage: input.summary,
      },
      null,
      2,
    ),
  );
}
