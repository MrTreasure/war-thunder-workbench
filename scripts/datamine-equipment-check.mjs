import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { parseCSV, sensorKind } from "./datamine-equipment-parse.mjs";
import { fetchDatamineSource } from "./datamine-equipment-source.mjs";
import { commit, gameVersion, cacheDir } from "./datamine-equipment-collect.mjs";
const facts = JSON.parse(
  await readFile(new URL("../data/generated/datamine-equipment-facts.json", import.meta.url), "utf8"),
);
const sha = (b) => createHash("sha256").update(b).digest("hex");
test("pinned candidate covers the equipment directory and complete four-language CSV indexes", () => {
  assert.equal(facts.commit, commit);
  assert.equal(facts.gameVersion, gameVersion);
  assert.equal(facts.status, "candidate");
  assert.equal(facts.coverage.acquisitionComplete, true);
  assert.equal(facts.coverage.directoryFiles, 78);
  assert.equal(facts.coverage.parsedEquipmentFiles, 78);
  assert.equal(facts.coverage.matchedCurrentLoadoutNames, 39);
  for (const kind of ["weaponry", "modifications"])
    for (const row of Object.values(facts.localization[kind]))
      assert.deepEqual(Object.keys(row.names).sort(), ["en", "ja", "ru", "zh"]);
  assert.ok(!JSON.stringify(facts).includes("htmlSha256"));
});
test("optical tracker implementation enum cannot become radar; Kopyo keeps mode RCS conditions", () => {
  assert.equal(
    sensorKind({ type: "radar", transivers: { track: { targetSignatureType: "optic" } } }),
    "optical-tracker",
  );
  assert.equal(facts.equipment.ntps_mercury.kind, "optical-targeting-pod");
  assert.equal(facts.equipment.rls_kopio_25.kind, "radar-pod");
  const ranges = facts.equipment.rls_kopio_25.sensors
    .flatMap((s) => s.parameters)
    .filter((p) => p.label === "参考/配置距离");
  assert.ok(ranges.length);
  for (const p of ranges) {
    assert.equal(p.unit, "m");
    assert.ok(p.conditions.transivers);
    assert.match(p.note, /不保证/);
  }
});
test("explicit masses and aircraft-specific Mercury identity remain separate", () => {
  for (const [id, mass] of [
    ["ntps_mercury", 211.5],
    ["rls_kopio_25", 90],
    ["su_hod_pod", 265],
  ])
    assert.equal(facts.equipment[id].massKg, mass);
  assert.ok(facts.equipment.ntps_mercury.vehicleBindings.some((b) => b.vehicleId === "su_25t"));
  assert.ok(!facts.equipment.ntps_mercury.vehicleBindings.some((b) => b.vehicleId === "su_25tm"));
  const merc = facts.equipment.ntps_mercury.vehicleBindings.find((b) => b.vehicleId === "su_25t");
  assert.ok(
    merc.parameters.some(
      (p) => p.label === "夜视配置分辨率" && JSON.stringify(p.value) === "[900,500]",
    ),
  );
  const hod = facts.equipment.su_hod_pod.vehicleBindings.find((b) => b.vehicleId === "su_25tm");
  assert.ok(
    hod.parameters.some(
      (p) => p.label === "夜视配置分辨率" && JSON.stringify(p.value) === "[500,300]",
    ),
  );
});
test("every equipment parameter resolves to the exact verified source JSON value", async () => {
  const documents = new Map();
  let count = 0;
  for (const e of Object.values(facts.equipment)) {
    for (const p of e.sources) assert.ok(facts.sources[p], p);
    for (const p of [
      ...e.parameters,
      ...e.sensors.flatMap((s) => s.parameters),
      ...e.vehicleBindings.flatMap((b) => b.parameters),
    ]) {
      assert.equal(p.sourceKind, "datamine");
      assert.equal(p.sourceSha256, facts.sources[p.sourcePath].sha256);
      assert.deepEqual(p.sources, [p.sourcePath]);
      if (!documents.has(p.sourcePath)) {
        const b = await readFile(join(cacheDir, commit, p.sourcePath));
        assert.equal(sha(b), p.sourceSha256);
        documents.set(p.sourcePath, JSON.parse(b));
      }
      let actual = documents.get(p.sourcePath);
      for (const m of p.jsonPath.matchAll(/\[("(?:\\.|[^"\\])*"|\d+)\]/g))
        actual = actual[JSON.parse(m[1])];
      assert.deepEqual(actual, p.value, p.jsonPath);
      count++;
    }
  }
  assert.ok(count > 3000);
  console.log(`Validated ${count} parameter pointers against ${documents.size} source documents`);
});
test("CSV parser keeps quoted delimiters, escaped quotes, and multiline names", () => {
  assert.deepEqual(parseCSV('"id";"a;""b"""\n"line";"x\ny"'), [
    ["id", 'a;"b"'],
    ["line", "x\ny"],
  ]);
  assert.throws(() => parseCSV('"unterminated'), /Unterminated/);
});
test("local snapshot requires sidecar proofs; corrupt SHA256 or Git blob proof stops reads", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "wt-equipment-source-"));
  try {
    const path = "aces.vromfs.bin_u/gamedata/weapons/equipment/fixture.blkx";
    const local = join(temporary, commit, path);
    await mkdir(dirname(local), { recursive: true });
    const body = Buffer.from('{"fixture":true}');
    await writeFile(local, body);
    const options = {
      commit,
      offline: true,
      snapshotCacheDir: temporary,
      cacheDir: join(temporary, "empty"),
    };
    await assert.rejects(fetchDatamineSource(path, options), /Verified offline/);
    const proof = {
      repository: "gszabi99/War-Thunder-Datamine",
      commit,
      path,
      url: `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${commit}/${path}`,
      checkedAt: new Date().toISOString(),
      bytes: body.length,
      sha256: sha(body),
    };
    await writeFile(`${local}.source.json`, JSON.stringify(proof));
    assert.deepEqual((await fetchDatamineSource(path, options)).body, body);
    await writeFile(`${local}.source.json`, JSON.stringify({ ...proof, sha256: "0".repeat(64) }));
    await assert.rejects(fetchDatamineSource(path, options), /integrity mismatch/);
    await writeFile(
      `${local}.source.json`,
      JSON.stringify({ ...proof, gitBlobSha1: "0".repeat(40) }),
    );
    await assert.rejects(fetchDatamineSource(path, options), /integrity mismatch/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
