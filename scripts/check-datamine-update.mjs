import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  semanticDiff,
  parseLocalizationCSV,
  compareInputs,
  markdownReport,
} from "./datamine-update.mjs";
import { datamineRepository } from "./datamine-source.mjs";

const execute = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const script = join(root, "scripts/datamine-update.mjs");
const baseline = "a".repeat(40),
  candidate = "b".repeat(40);
const digest = (body) => createHash("sha256").update(body).digest("hex");
const changes = semanticDiff(
  { absentLater: 4, zero: null, br: { rb: 0 }, array: [1, 2] },
  { zero: 0, br: { rb: 1, trb: 0 }, array: [2, 1] },
);
assert.equal(changes.truncated, false);
assert.deepEqual(changes.changes.find((change) => change.field === "/absentLater").after, {
  present: false,
  value: null,
});
assert.deepEqual(changes.changes.find((change) => change.field === "/zero").after, {
  present: true,
  value: 0,
});
assert.equal(changes.changes.find((change) => change.field === "/br/trb").label, "added");
assert.equal(semanticDiff({ a: 1, b: 2 }, { a: 2, b: 3 }, 1).truncated, true);
assert.equal(semanticDiff({ b: 1, a: 2 }, { a: 2, b: 1 }).changes.length, 0);
assert.equal(semanticDiff({ "a/b~c": 1 }, { "a/b~c": 2 }).changes[0].field, "/a~1b~0c");
const csv = parseLocalizationCSV(
  '\uFEFF"key";"<English>";"<Chinese>"\r\n"unit";"A; B";"中"\r\n"multi";"a\n""b""";""\r\n',
);
assert.equal(csv.rows.unit["<English>"], "A; B");
assert.equal(csv.rows.multi["<English>"], 'a\n"b"');
assert.throws(() => parseLocalizationCSV("key;value\na;1\na;2\n"), /duplicate/u);
assert.throws(() => parseLocalizationCSV('key;value\na;"unfinished'), /Unclosed/u);
assert.throws(() => parseLocalizationCSV("key;value\na\n"), /Incomplete/u);
const states = {
  added: [
    { state: "missing" },
    { state: "available", data: { value: 0 }, source: { sha256: "1" } },
  ],
  removed: [{ state: "available", data: {}, source: { sha256: "2" } }, { state: "missing" }],
  unknown: [{ state: "unavailable" }, { state: "available", data: {}, source: { sha256: "2" } }],
  neither: [{ state: "missing" }, { state: "missing" }],
};
const records = await compareInputs(
  Object.keys(states).map((path) => ({ path })),
  baseline,
  candidate,
  { maxChanges: 10 },
  async (spec, commit) => states[spec.path][commit === baseline ? 0 : 1],
);
assert.deepEqual(
  records.map((record) => record.label),
  ["added", "removed", "unavailable", "unavailable"],
);
await assert.rejects(
  compareInputs([{ path: "blocked" }], baseline, candidate, {}, async () => {
    throw Object.assign(new Error("HTTP 429"), { status: 429 });
  }),
  /429/u,
);
const help = await execute(process.execPath, [script], { cwd: root });
assert.match(help.stdout, /No arguments or --help/u);
await assert.rejects(
  execute(
    process.execPath,
    [script, "--baseline", "master", "--candidate", candidate, "--network"],
    { cwd: root },
  ),
  /explicit full/u,
);
await assert.rejects(
  execute(process.execPath, [script, "--baseline", baseline, "--candidate", candidate], {
    cwd: root,
  }),
  /exactly one/u,
);
await mkdir(join(root, "artifacts"), { recursive: true });
const temporary = await mkdtemp(join(root, "artifacts/check-datamine-update-"));
try {
  const cacheDir = join(temporary, "cache");
  const sourcePath = "char.vromfs.bin_u/config/wpcost.blkx";
  const old = { jet: { cost: 0, rank: 1, rankHistorical: 2, modification: { cost: 0 } } };
  const next = {
    jet: { cost: 100, rank: 1, rankHistorical: 3, conditional: { weapon: "missile", delta: 2 } },
  };
  for (const [commit, data, version] of [
    [baseline, old, "2.61.0.9"],
    [candidate, next, "2.61.0.58"],
  ]) {
    const body = Buffer.from(JSON.stringify(data));
    const filename = resolve(cacheDir, commit, sourcePath);
    const source = {
      repository: datamineRepository,
      commit,
      path: sourcePath,
      url: `https://raw.githubusercontent.com/${datamineRepository}/${commit}/${sourcePath}`,
      checkedAt: "2026-12-01T00:00:00.000Z",
      bytes: body.length,
      sha256: digest(body),
      parserVersion: "fixture-v1",
    };
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, body);
    await writeFile(`${filename}.source.json`, JSON.stringify(source));
    const metadata = Buffer.from(
      JSON.stringify({
        sha: commit,
        commit: {
          tree: { sha: "c".repeat(40) },
          message: version,
          committer: { date: source.checkedAt },
        },
      }),
    );
    const metadataFile = join(cacheDir, "_commit-metadata", `${commit}.json`);
    await mkdir(dirname(metadataFile), { recursive: true });
    await writeFile(metadataFile, metadata);
    await writeFile(
      `${metadataFile}.source.json`,
      JSON.stringify({
        ...source,
        path: `commits/${commit}`,
        url: `https://api.github.com/repos/${datamineRepository}/commits/${commit}`,
        bytes: metadata.length,
        sha256: digest(metadata),
      }),
    );
  }
  const output = join(temporary, "report");
  const args = [
    script,
    "--baseline",
    baseline,
    "--candidate",
    candidate,
    "--offline",
    "--cache-dir",
    cacheDir,
    "--subset",
    "costs-br",
    "--output",
    output,
  ];
  await execute(process.execPath, args, {
    cwd: root,
    env: { ...process.env, WT_DATAMINE_PROXY: "http://127.0.0.1:1" },
  });
  const report = JSON.parse(await readFile(join(output, "report.json"), "utf8"));
  assert.equal(report.complete, true);
  assert.equal(report.metadata.candidate.versionInMessage, "2.61.0.58");
  assert.equal(report.scope.repositoryWide, false);
  assert.equal(report.records[0].label, "changed");
  assert.equal(report.records[0].baseline.source.checkedAt, "2026-12-01T00:00:00.000Z");
  assert.equal(report.records[0].baseline.source.sha256, digest(Buffer.from(JSON.stringify(old))));
  assert.equal(report.records[0].candidate.source.commit, candidate);
  assert.match(await readFile(join(output, "report.md"), "utf8"), /rankHistorical/u);
  assert.equal(markdownReport(report), await readFile(join(output, "report.md"), "utf8"));
  await assert.rejects(execute(process.execPath, args, { cwd: root }), /EEXIST/u);
  await writeFile(resolve(cacheDir, candidate, sourcePath), "corrupted");
  const brokenOutput = join(temporary, "broken");
  await assert.rejects(
    execute(process.execPath, [...args.slice(0, -1), brokenOutput], { cwd: root }),
    (error) => error.code === 2,
  );
  const broken = JSON.parse(await readFile(join(brokenOutput, "report.json"), "utf8"));
  assert.equal(broken.complete, false);
  assert.equal(broken.records[0].label, "unavailable");
  assert.deepEqual(
    JSON.parse(await readFile(resolve(cacheDir, baseline, sourcePath), "utf8")),
    old,
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
console.log(
  "Datamine update offline CLI, semantic comparison, provenance, corruption, incomplete status and overwrite checks passed.",
);
