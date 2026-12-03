import test from "node:test";
import assert from "node:assert/strict";
import { trainingResourceId, validateTrainingLinks } from "../src/training-mission-links.ts";

const owner = "user-private-42", sig = "a".repeat(64), hash = "1".repeat(64);
const ids = [`cas-japan-standard.${hash.slice(0, 16)}.blk`, `cas-japan-training.${hash.slice(0, 16)}.zip`];
function response() {
  return { ownerUserId: owner, attribution: "link_owner", items: ids.map((resourceId, n) => ({
    resourceId, url: `https://api.mrtreasure.cc/wt-stats/v1/public/training/${resourceId}?uid=${owner}&sig=${sig}`,
    sha256: hash, bytes: 100, module: "cas", mapId: "japan", difficulty: n ? "all" : "standard", type: n ? "zip" : "blk",
  })) };
}
test("extracts content-addressed real BLK resources, rejects TXT transport", () => {
  assert.equal(trainingResourceId(`https://render.mrtreasure.cc/abc/${ids[0]}`, "blk"), ids[0]);
  assert.throws(() => trainingResourceId("https://render.mrtreasure.cc/a.blk.txt", "blk"));
});
test("validates and orders the exact owner and resource pair", () => {
  const data = response(); data.items.reverse();
  assert.deepEqual(validateTrainingLinks(data, owner, ids).map((x) => x.resourceId), ids);
});
for (const [name, mutate] of [
  ["old response owner", (x) => { x.ownerUserId = "old-user"; }],
  ["old URL owner", (x) => { x.items[0].url = x.items[0].url.replace(owner, "old-user"); }],
  ["duplicate uid", (x) => { x.items[0].url += `&uid=${owner}`; }],
  ["session token query", (x) => { x.items[0].url += "&token=secret"; }],
  ["foreign origin", (x) => { x.items[0].url = x.items[0].url.replace("api.mrtreasure.cc", "evil.example"); }],
  ["cross-file URL", (x) => { x.items[0].url = x.items[0].url.replace(ids[0], ids[1]); }],
  ["malformed signature", (x) => { x.items[0].url = x.items[0].url.replace(sig, "bad"); }],
  ["mismatched type", (x) => { x.items[0].type = "zip"; }],
  ["mismatched content hash", (x) => { x.items[0].sha256 = "2".repeat(64); }],
  ["mismatched map", (x) => { x.items[0].mapId = "vietnam"; }],
  ["mismatched difficulty", (x) => { x.items[0].difficulty = "pressure"; }],
  ["duplicate resource", (x) => { x.items[1] = x.items[0]; }],
]) test(`rejects ${name}`, () => {
  const data = response(); mutate(data);
  assert.throws(() => validateTrainingLinks(data, owner, ids));
});
