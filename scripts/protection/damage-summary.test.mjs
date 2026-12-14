import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeDamage } from "../../previews/protection-result/damage-summary.mjs";
const parts = { engine: { label: "发动机", internal: true, group: "power_block" },
  crew: { label: "炮手", internal: true, group: "crew" }, armor: { label: "装甲", internal: false, group: "hull" } };
const payload = { analysis: { status: "stopped" }, damage: { shots: 1, destroyed: true, reason: "ammo-detonation",
  changes: [{ id: "engine", hpLost: 5 }, { id: "crew", hpLost: 40 }, { id: "armor", hpLost: 10 }],
  parts: { engine: { healthUnits: 100 }, crew: { healthUnits: 0 } } } };
test("compact report includes only newly damaged internals and crew with explicit fire uncertainty", () => {
  assert.deepEqual(summarizeDamage(payload, parts), { internals: "发动机（受损）", crew: "炮手（失能）",
    fire: "缺少完整起火参数，无法判定", detonation: "此前累计殉爆致毁", conclusion: "是，本发直接击毁" });
});
test("cumulative and uncomputed outcomes never claim a fresh-target one-shot kill", () => {
  const summarize = patch => summarizeDamage({ ...payload, damage: { ...payload.damage, ...patch } }, parts);
  assert.equal(summarize({ shots: 2 }).conclusion, "本发完成击毁（含此前累计损伤）");
  assert.equal(summarize({ blocked: true }).conclusion, "载具此前已击毁，本发未计算");
  assert.equal(summarize({ incomplete: true }).detonation, "未判定");
  assert.equal(summarize({ changes: [] }).crew, "本发无新增损伤");
  assert.equal(summarize({ destroyed: false, reason: null }).conclusion, "否，本发未击毁");
});
test("same-label components appear once with damage counts and duplicate IDs are not counted twice", () => {
  const p = { a: { label: "弹药", internal: true, group: "ammo" }, b: { label: "弹药", internal: true, group: "ammo" } };
  const result = summarizeDamage({ ...payload, damage: { ...payload.damage,
    parts: { a: { healthUnits: 0 }, b: { healthUnits: 20 } },
    changes: [{ id: "a", hpLost: 10 }, { id: "b", hpLost: 5 }, { id: "a", hpLost: 10 }],
  } }, p);
  assert.equal(result.internals, "弹药（损毁 1处、受损 1处）");
});
