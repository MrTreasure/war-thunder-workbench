import test from "node:test";
import assert from "node:assert/strict";
import { penetrationReadout } from "../../previews/protection-result/penetration-readout.mjs";
const parts = { front: { internal: false }, wedge: { internal: false }, engine: { internal: true } };
const layer = (node, required) => ({ members: [{ node }], required, penetrated: node !== "engine" });
test("aim readout compares the complete armor prefix with round penetration and excludes engine resistance", () => {
  const p = { verdicts: { armor: "penetrated", path: "stopped" }, analysis: { initial: 557,
    layers: [layer("wedge", 100), layer("front", 311), layer("engine", 200)] } };
  assert.deepEqual(penetrationReadout(p, parts), { verdict: "penetrated", title: "可击穿", armorMm: 411, penetrationMm: 557, scope: "入口装甲路径" });
  assert.equal(penetrationReadout(p, parts, "path").title, "不可击穿");
  assert.equal(penetrationReadout(p, parts, "path").armorMm, 611);
  p.verdicts.armor = "unknown";
  assert.equal(penetrationReadout(p, parts).armorMm, null);
  assert.equal(penetrationReadout(p, parts).title, "待核对");
});
