import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadoutEquipmentEntry, loadoutEquipmentParameters } from "../src/loadout-equipment.ts";
const registry = JSON.parse(await readFile(new URL("../data/loadout-equipment.json", import.meta.url)));
assert.match(registry.commit, /^[a-f0-9]{40}$/u);
assert.match(registry.gameVersion, /^\d+\.\d+\.\d+\.\d+$/u);
assert(registry.entries.length > 0);
for (const entry of registry.entries) {
  assert.match(entry.loadoutHash, /^[a-f0-9]{64}$/u);
  assert.equal(new Set(entry.fields.map((field) => field.id)).size, entry.fields.length);
  assert.equal(loadoutEquipmentParameters(entry.vehicleId, entry.name, "0".repeat(64)).length, 0);
  assert.equal(loadoutEquipmentParameters("unknown-vehicle", entry.name, entry.loadoutHash).length, 0);
  assert.equal(loadoutEquipmentParameters(entry.vehicleId, entry.name, entry.loadoutHash, entry.fields).length, 0);
  for (const field of entry.fields) {
    const proof = registry.sources[field.sourcePath];
    assert(proof, field.sourcePath);
    assert.equal(proof.commit, registry.commit);
    assert.equal(field.sourceSha256, proof.sha256);
    assert(proof.bytes > 0);
    assert(Number.isFinite(Date.parse(proof.checkedAt)));
    assert.match(proof.url, new RegExp(`^https://raw\\.githubusercontent\\.com/gszabi99/War-Thunder-Datamine/${registry.commit}/`));
    // Aircraft ESM/RWR receiver ranges are never attached as pod radar ranges.
    assert(!field.sourcePath.includes("spo_150_esm"));
  }
}
const kopyo = registry.entries.find((entry) => entry.vehicleId === "su_25tm" && entry.name === "Kopyo-25 radar pod");
assert(kopyo);
assert(kopyo.fields.some((field) => field.label.includes("RCS 5 m²") && field.value === "35 千米"));
const old = loadoutEquipmentEntry("su_25tm", "Mercury targeting pod", "57c92985ed458b81624a6bb670c8d7cd4bcef7dbfdb35f5d6ee80e65f12697f4");
assert.equal(old.commit, "ea96f3af75afe1d858f80ac13f212db218bc69ca");
assert(!old.fields.some((field) => field.label.includes("热成像")));
assert.equal(loadoutEquipmentEntry("su_25tm", "Khod targeting pod", old.loadoutHash), undefined);
console.log(`Equipment display verified: ${registry.entries.length} aircraft/revision bindings, source proofs, RCS conditions, legacy Mercury isolation.`);
