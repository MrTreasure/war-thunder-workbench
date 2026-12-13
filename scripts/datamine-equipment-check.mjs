import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, mkdir, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";

import { createSourceReader, pool } from "./datamine-loadout-source.mjs";
import { parseCSV, sensorKind } from "./datamine-equipment-parse.mjs";
import { readDatamineSource, listGitDirectory } from "./datamine-equipment-source.mjs";
import { commit, gameVersion, localOptionsFromArgs } from "./datamine-equipment-collect.mjs";
const repositoryPath = localOptionsFromArgs().repositoryPath || process.env.WT_DATAMINE_REPOSITORY;
const facts = repositoryPath
  ? JSON.parse(
      await readFile(
        new URL("../data/generated/datamine-equipment-facts.json", import.meta.url),
        "utf8",
      ),
    )
  : null;
const full = {
  skip: !repositoryPath && "Set WT_DATAMINE_REPOSITORY or --repository for full candidate audit",
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
test(
  "pinned candidate covers the equipment directory and complete four-language CSV indexes",
  full,
  () => {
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
  },
);
test(
  "optical tracker implementation enum cannot become radar; Kopyo keeps mode RCS conditions",
  full,
  () => {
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
  },
);
test("explicit masses and aircraft-specific Mercury identity remain separate", full, () => {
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
test(
  "every equipment parameter resolves to the exact verified source JSON value",
  full,
  async () => {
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
          const { body: b, source } = await readDatamineSource(p.sourcePath, {
            repositoryPath,
            commit,
          });
          assert.equal(source.bytes, facts.sources[p.sourcePath].bytes);
          if (facts.sources[p.sourcePath].gitBlobSha1)
            assert.equal(source.gitBlobSha1, facts.sources[p.sourcePath].gitBlobSha1);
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
  },
);
test("CSV parser keeps quoted delimiters, escaped quotes, and multiline names", () => {
  assert.deepEqual(parseCSV('"id";"a;""b"""\n"line";"x\ny"'), [
    ["id", 'a;"b"'],
    ["line", "x\ny"],
  ]);
  assert.throws(() => parseCSV('"unterminated'), /Unterminated/);
});
test("Git fixture: pinned bytes, case, directory entries, proofs and fail-closed reads", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "wt-facts-git-"));
  const run = (...args) =>
    execFileSync("git", args, {
      cwd: temporary,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@localhost",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@localhost",
      },
      encoding: "utf8",
    }).trim();
  try {
    run("init", "--quiet");
    const directory = "aces.vromfs.bin_u/gamedata/weapons/equipment";
    const path = `${directory}/Fixture.blkx`;
    const local = join(temporary, path);
    await mkdir(dirname(local), { recursive: true });
    const body = Buffer.from('{"payload":{"mass":42}}');
    await writeFile(local, body);
    await writeFile(join(temporary, "invalid.blkx"), "{broken");
    run("add", ".");
    run("commit", "--quiet", "-m", "fixture");
    const pin = run("rev-parse", "HEAD");
    await writeFile(local, '{"payload":{"mass":99}}');
    run("add", ".");
    run("commit", "--quiet", "-m", "later bytes");
    await writeFile(local, "dirty worktree bytes");
    const options = { repositoryPath: temporary, commit: pin, parserVersion: "fixture-v1" };
    const result = await readDatamineSource(path, options);
    assert.deepEqual(result.body, body);
    assert.equal(result.source.commit, pin);
    assert.equal(result.source.sha256, sha(body));
    assert.equal(result.source.bytes, body.length);
    assert.equal(result.source.gitBlobSha1, run("rev-parse", `${pin}:${path}`));
    assert.equal(result.source.parserVersion, "fixture-v1");
    assert.equal(
      result.source.url,
      `https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${pin}/${path}`,
    );
    assert.ok(Number.isFinite(Date.parse(result.source.checkedAt)));
    assert.ok(Number.isFinite(Date.parse(result.source.readAt)));
    const { entries } = await listGitDirectory({ ...options, path: directory });
    assert.deepEqual(
      entries.map((e) => e.path),
      [path],
    );
    assert.equal(entries[0].type, "blob");
    await assert.rejects(listGitDirectory({ ...options, path: `${directory}/missing` }), {
      code: "SOURCE_ABSENT",
    });
    await assert.rejects(listGitDirectory({ ...options, path }), /directory tree/);
    assert.ok(
      !(await readdir(temporary, { recursive: true })).some(
        (name) => name.endsWith(".source.json") || name.includes("private-datamine-cache"),
      ),
    );
    await assert.rejects(readDatamineSource(path.toLowerCase(), options), {
      code: "SOURCE_ABSENT",
    });
    await assert.rejects(
      readDatamineSource(path, { ...options, commit: "0".repeat(40) }),
      (e) => e.code !== "SOURCE_ABSENT",
    );
    const read = createSourceReader(options);
    assert.equal((await read(path)).data.payload.mass, 42);
    assert.equal((await read(path)).proof.parserVersion, "datamine-loadouts-v1");
    await assert.rejects(read("invalid.blkx"), SyntaxError);
    assert.deepEqual((await pool(["missing.blkx"], read))[0].code, "SOURCE_ABSENT");
    await assert.rejects(
      pool([path], async () => {
        throw new Error("corrupt object");
      }),
      /corrupt object/,
    );
    // A damaged object is an error, never evidence that a source path was absent.
    const blob = result.source.gitBlobSha1;
    await rm(join(temporary, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    await assert.rejects(readDatamineSource(path, options), (e) => e.code !== "SOURCE_ABSENT");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("facts refuse partial/promisor and shallow repositories before reading objects", async () => {
  for (const mode of ["partial", "shallow"]) {
    const repositoryPath = await mkdtemp(join(tmpdir(), `wt-facts-${mode}-`));
    const run = (...args) => execFileSync("git", args, { cwd: repositoryPath, encoding: "utf8" });
    try {
      run("init", "--quiet");
      if (mode === "partial") run("config", "remote.origin.promisor", "true");
      else await writeFile(join(repositoryPath, ".git", "shallow"), "a".repeat(40) + "\n");
      await assert.rejects(
        readDatamineSource("version", { repositoryPath, commit }),
        /complete Git repository/,
      );
    } finally {
      await rm(repositoryPath, { recursive: true, force: true });
    }
  }
});
