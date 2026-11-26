import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  compactLineupCode,
  decodeLineup,
  encodeLineup,
  legacyLineupCode,
  shareCountry,
} from "../src/lineup-share-code.ts";

const rules = JSON.parse(readFileSync(new URL("../data/lineup-rules.json", import.meta.url)));
const codes = {
  "0A": "leading-zero",
  "0a": "leading-zero-lowercase",
  A0: "trailing-zero",
  a0: "trailing-zero-lowercase",
  "01": "vehicle-5",
  10: "vehicle-6",
  "0B": "vehicle-7",
  A1: "vehicle-8",
  A2: "vehicle-9",
  A3: "vehicle-10",
  A4: "vehicle-11",
};
const entries = Object.entries(codes);
const pad = (slots) => Array.from({ length: rules.maxSlots }, (_, index) => slots[index] ?? null);

test("compact exports omit trailing empties and preserve single and consecutive gaps", () => {
  const slots = [codes["0A"], null, codes.A0, null, null, codes["0a"]];
  const compact = "US0A.A0-20a";
  const legacy = `US0A00A000000a${"00".repeat(5)}`;
  assert.equal(encodeLineup("usa", slots, codes, rules), compact);
  assert.equal(shareCountry(` \n${compact}\t`, rules), "usa");
  assert.deepEqual(decodeLineup(compact, "usa", codes, rules), pad(slots));
  assert.deepEqual(decodeLineup(legacy, "usa", codes, rules), pad(slots));
  assert.equal(compactLineupCode(legacy, rules), compact);
  assert.equal(legacyLineupCode(compact, rules), legacy);
});

test("empty, last-slot-only, and full lineups are unambiguous", () => {
  assert.equal(encodeLineup("usa", [], codes, rules), "US");
  assert.deepEqual(decodeLineup("US", "usa", codes, rules), pad([]));
  const last = [...Array(10).fill(null), codes.a0];
  assert.equal(encodeLineup("usa", last, codes, rules), "US-Aa0");
  assert.deepEqual(decodeLineup("US-Aa0", "usa", codes, rules), last);
  const full = entries.map(([, id]) => id);
  const packed = `US${entries.map(([pair]) => pair).join("")}`;
  assert.equal(encodeLineup("usa", full, codes, rules), packed);
  assert.deepEqual(decodeLineup(packed, "usa", codes, rules), full);
});

test("all 2,048 occupancy patterns preserve exact positions in both directions", () => {
  for (let mask = 0; mask < 1 << rules.maxSlots; mask++) {
    const slots = entries.map(([, id], index) => (mask & (1 << index) ? id : null));
    const pairs = entries.map(([pair], index) => (slots[index] ? pair : rules.emptyCode));
    const legacy = `US${pairs.join("")}`;
    const compact = encodeLineup("usa", slots, codes, rules);
    assert.ok(compact.length <= legacy.length, `mask ${mask}`);
    assert.deepEqual(decodeLineup(compact, "usa", codes, rules), slots, `mask ${mask}`);
    assert.deepEqual(decodeLineup(legacy, "usa", codes, rules), slots, `mask ${mask}`);
    assert.equal(legacyLineupCode(compact, rules), legacy);
    assert.equal(compactLineupCode(legacy, rules), mask ? compact : "");
  }
});

test("invalid syntax, wrong country, duplicates, and unknown codes fail without losing positions", () => {
  for (const raw of [
    "US0",
    "US0 A",
    "US0A.",
    "US0A-2",
    "US0A-",
    "US-00A",
    "US-10A",
    "US-a0A",
    "US-BA0",
    "US-A.A0",
    "US000A",
    "US/0A",
    `US${"0A".repeat(12)}`,
  ]) {
    assert.throws(() => shareCountry(raw, rules), /格式/, raw);
  }
  assert.equal(shareCountry("DE0A", rules), "germany");
  assert.throws(() => shareCountry("us0A", rules), /国家码/);
  assert.throws(() => decodeLineup("DE0A", "usa", codes, rules), /对应国家/);
  assert.throws(() => decodeLineup("US-2z0", "usa", codes, rules), /槽位 3.*z0/);
  assert.throws(() => decodeLineup("US0A.0A", "usa", codes, rules), /重复载具/);
  assert.throws(() => encodeLineup("usa", [codes.A0, codes.A0], codes, rules), /多个槽位/);
  assert.throws(() => encodeLineup("usa", ["unknown"], codes, rules), /稳定编码/);
  assert.throws(() => encodeLineup("usa", Array(12).fill(null), codes, rules), /槽位上限/);
});

test("community display suppresses missing, malformed, and empty codes", () => {
  for (const raw of [undefined, null, 0, {}, "", " ", "US0A-", "US", `US${"00".repeat(11)}`]) {
    assert.equal(compactLineupCode(raw, rules), "");
  }
});
