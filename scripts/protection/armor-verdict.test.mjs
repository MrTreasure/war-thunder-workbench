import test from "node:test";
import assert from "node:assert/strict";
import { armorPathVerdict } from "../../previews/protection-result/engine/armor-verdict.mjs";

const parts = { wedge: { internal: false }, composite: { internal: false }, crew: { internal: true }, engine: { internal: true } };
const layer = (node, penetrated) => ({ node, members: [{ node }], penetrated });
test("armor includes exterior layers behind a penetrated wedge but excludes a later internal stop", () => {
  assert.equal(armorPathVerdict({ status: "stopped", layers: [layer("wedge", true), layer("composite", false)] }, parts), "stopped");
  assert.equal(armorPathVerdict({ status: "stopped", layers: [layer("wedge", true), layer("composite", true), layer("engine", false)] }, parts), "penetrated");
  assert.equal(armorPathVerdict({ status: "stopped", layers: [layer("wedge", false)] }, parts), "stopped");
});
test("unresolved exterior remains unknown while an unresolved internal contact delimits the known armor prefix", () => {
  assert.equal(armorPathVerdict({ status: "unsupported", node: "composite", layers: [layer("wedge", true)] }, parts), "unknown");
  assert.equal(armorPathVerdict({ status: "unsupported", node: "crew", layers: [layer("wedge", true)] }, parts), "penetrated");
  assert.equal(armorPathVerdict({ status: "unsupported", layers: [] }, parts), "unknown");
  assert.equal(armorPathVerdict({ status: "stopped", layers: [{ members: [{ node: "wedge" }, { node: "crew" }], penetrated: false }] }, parts), "unknown");
});
