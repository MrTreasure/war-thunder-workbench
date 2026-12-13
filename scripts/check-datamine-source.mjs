import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import {
  datamineRepository,
  fetchDatamineJSON,
  validateDatamineCommit,
} from "./datamine-source.mjs";

const cacheDir = await mkdtemp(resolve(tmpdir(), "wt-datamine-source-"));
const commit = "bf3b1a0a0a8b2cd3023f9db3185e0f6b86060669";
const path = "aces.vromfs.bin_u/gamedata/weapons/fixture.blkx";
try {
  for (const value of ["master", "bf3b1a0", "../commit", undefined])
    assert.throws(() => validateDatamineCommit(value));
  for (const path of ["../version", "/version", "https://example.com/version", "a/../version"])
    await assert.rejects(
      fetchDatamineJSON(path, { commit, cacheDir, offline: true }),
      /Invalid Datamine source path/u,
    );
  const body = Buffer.from(JSON.stringify({ knownZero: 0, disabled: false, unknown: null }));
  const source = {
    repository: datamineRepository,
    commit,
    path,
    url: `https://raw.githubusercontent.com/${datamineRepository}/${commit}/${path}`,
    checkedAt: "2026-12-03T00:00:00.000Z",
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
    parserVersion: "fixture-v1",
  };
  const destination = resolve(cacheDir, commit, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, body);
  await writeFile(`${destination}.source.json`, JSON.stringify(source));
  const snapshot = await fetchDatamineJSON(path, {
    commit,
    cacheDir,
    offline: true,
    parserVersion: "fixture-v2",
  });
  assert.deepEqual(snapshot.data, { knownZero: 0, disabled: false, unknown: null });
  assert.equal(snapshot.source.checkedAt, source.checkedAt);
  assert.equal(snapshot.source.parserVersion, "fixture-v2");
  await writeFile(destination, "{}");
  await assert.rejects(
    fetchDatamineJSON(path, { commit, cacheDir, offline: true }),
    /Verified offline/u,
  );
  await writeFile(destination, body);
  await writeFile(
    `${destination}.source.json`,
    JSON.stringify({ ...source, commit: "0".repeat(40) }),
  );
  await assert.rejects(
    fetchDatamineJSON(path, { commit, cacheDir, offline: true }),
    /Verified offline/u,
  );
  console.log(
    "Datamine sources: explicit commits, bounded paths, verified offline reuse, unchanged fetch times and unknown/zero/false passed.",
  );
} finally {
  await rm(cacheDir, { recursive: true, force: true });
}
