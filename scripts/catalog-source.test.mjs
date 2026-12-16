import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  sourceNames,
  decodeSource,
  hydrateCatalogSource,
  validateSourceLock,
  cleanCatalogSource,
} from "./catalog-source.mjs";
const sha = (b) => createHash("sha256").update(b).digest("hex");
function fixture() {
  const files = Object.fromEntries(
    sourceNames.map((name) => [name, JSON.stringify({ name }) + "\n"]),
  );
  const body = Buffer.from(
    `export default ${JSON.stringify(gzipSync(JSON.stringify(files)).toString("base64"))};\n`,
  );
  const lock = {
    schemaVersion: 1,
    sourceCommit: "a".repeat(40),
    sha256: sha(body),
    bytes: body.length,
    path: `catalog-build/v1/catalog-build.${sha(body).slice(0, 16)}.js`,
    files: Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        name,
        { bytes: Buffer.byteLength(text), sha256: sha(text) },
      ]),
    ),
  };
  return { files, body, lock };
}
test("maintenance source rejects corrupted bytes and unlisted extraction paths", () => {
  const { files, body, lock } = fixture();
  assert.deepEqual(decodeSource(body, lock), files);
  assert.throws(() => decodeSource(Buffer.from("corrupt"), lock), /hash mismatch/);
  const unsafe = structuredClone(lock);
  unsafe.files["../outside.json"] = unsafe.files["trees.json"];
  delete unsafe.files["trees.json"];
  assert.throws(() => validateSourceLock(unsafe), /Invalid catalog build-source lock/);
  const wrongFile = structuredClone(lock);
  wrongFile.files["trees.json"].sha256 = "b".repeat(64);
  assert.throws(() => decodeSource(body, wrongFile), /file hash mismatch/);
});
test("hydration restores missing inputs, preserves edited candidates and reuses verified cache", async () => {
  const { body, lock } = fixture();
  const directory = await mkdtemp(join(tmpdir(), "wt-catalog-source-"));
  try {
    await mkdir(join(directory, "data"));
    await writeFile(join(directory, "data/catalog-build-source.json"), JSON.stringify(lock));
    const changed = '{"edited":true}\n';
    await writeFile(join(directory, "data/trees.json"), changed);
    let requests = 0;
    const fetchSource = async (url) => {
      assert.equal(url, "https://assets.mrtreasure.cc/war-thunder/" + lock.path);
      requests++;
      return new Response(body);
    };
    await hydrateCatalogSource({ directory, fetchSource });
    assert.equal(await readFile(join(directory, "data/trees.json"), "utf8"), changed);
    assert.equal(requests, 1);
    await rm(join(directory, "data/research.json"));
    await hydrateCatalogSource({
      directory,
      fetchSource: () => {
        throw Error("offline");
      },
    });
    assert.equal(
      JSON.parse(await readFile(join(directory, "data/research.json"), "utf8")).name,
      "research.json",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("cleanup refuses edited inputs before deleting any canonical file", async () => {
  const { files, lock } = fixture();
  const directory = await mkdtemp(join(tmpdir(), "wt-catalog-clean-"));
  try {
    await mkdir(join(directory, "data"));
    await writeFile(join(directory, "data/catalog-build-source.json"), JSON.stringify(lock));
    for (const [name, text] of Object.entries(files))
      await writeFile(join(directory, "data", name), text);
    await writeFile(join(directory, "data/research.json"), '{"edited":true}');
    await assert.rejects(cleanCatalogSource({ directory }), /Refusing to remove edited/);
    assert.equal(await readFile(join(directory, "data/trees.json"), "utf8"), files["trees.json"]);
    await writeFile(join(directory, "data/research.json"), files["research.json"]);
    await mkdir(join(directory, "data/generated/protection-targets"), { recursive: true });
    await writeFile(
      join(directory, "data/generated/protection-targets/retain.json"),
      "unrelated feature output",
    );
    await cleanCatalogSource({ directory });
    assert.equal(
      await readFile(join(directory, "data/generated/protection-targets/retain.json"), "utf8"),
      "unrelated feature output",
    );
    await assert.rejects(readFile(join(directory, "data/trees.json")), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

import { compactEvidence, fieldEvidence, countrySnapshot } from "./catalog-optimization.mjs";
test("shared evidence retains distinct reads, detects corruption and prunes orphan references", () => {
  const proof = { version: { checkedAt: "A", sha256: "abc" } };
  const doc = {
    datamineNormalization: {
      fields: {
        a: { sourceEvidence: proof },
        b: { sourceEvidence: structuredClone(proof) },
        c: { sourceEvidence: { version: { ...proof.version, checkedAt: "B" } } },
      },
    },
  };
  compactEvidence(doc);
  const n = doc.datamineNormalization;
  assert.equal(Object.keys(n.evidenceByHash).length, 2);
  assert.deepEqual(fieldEvidence(n, n.fields.a), proof);
  assert.notEqual(n.fields.a.sourceEvidenceRef, n.fields.c.sourceEvidenceRef);
  delete n.fields.c;
  compactEvidence(doc);
  assert.equal(Object.keys(n.evidenceByHash).length, 1);
  n.evidenceByHash[n.fields.a.sourceEvidenceRef].version.sha256 = "bad";
  assert.throws(() => compactEvidence(doc), /mismatch/);
});
test("global-only changes reuse verified snapshots; new and promoted entries invalidate their own country", () => {
  const prior = { commit: "a".repeat(40), version: "1.0.0.0" },
    next = { commit: "b".repeat(40), version: "1.0.0.1" };
  const base = { datamine: prior, country: "example", trees: {}, previewVehicles: [] };
  const first = countrySnapshot(base);
  const index = { datamine: prior, sha256: sha(first.csv) };
  const check = countrySnapshot({ ...base, datamine: next }, index);
  assert.equal(check.csv, first.csv);
  const preview = { ...base, datamine: next, previewVehicles: [{ unit: { id: "new" } }] };
  const added = countrySnapshot(preview, index);
  assert.notEqual(added.csv, first.csv);
  assert.deepEqual(added.body.datamine, next);
  const shipped = countrySnapshot(
    { ...base, datamine: next, trees: { ground: [{ id: "new" }] } },
    { datamine: next, sha256: sha(added.csv) },
  );
  assert.notEqual(shipped.csv, added.csv);
});
