import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import assert from "node:assert/strict";

const directory = process.argv[2];
if (!directory) throw Error("Usage: node scripts/protection/audit.mjs <private input directory>");
const sources = {};
async function read(name) {
  const bytes = await readFile(join(directory, name));
  sources[name] = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
  return JSON.parse(bytes);
}
const collision = await read("leopard-collision.json");
const unit = await read("leopard-unit.json");
const classes = await read("armor-classes.json");
const weapon = await read("weapon.json");
await read("damage-model.json");
await read("slope-effects.json");
await read("damage-types.json");
assert.equal(unit.model, process.argv[3] ?? "leopard_2a4");
assert.equal(collision.resource, `${unit.model}_collision`);
const definitions = new Map();
function walk(value, path = []) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key.endsWith("_dm")) {
      const list = definitions.get(key) ?? [];
      list.push({ path: [...path, key], properties: child });
      definitions.set(key, list);
    }
    walk(child, [...path, key]);
  }
}
walk(unit.DamageParts, ["DamageParts"]);
const names = new Set();
const nodes = collision.nodes.map((node) => {
  assert(!names.has(node.name), `Duplicate collision node: ${node.name}`);
  names.add(node.name);
  assert.equal(node.kind, "Mesh", `Unsupported geometry: ${node.name}`);
  assert.equal(node.indices.length % 3, 0);
  for (const index of node.indices)
    assert(Number.isInteger(index) && index >= 0 && index < node.positions.length);
  for (const vector of [...node.positions, ...node.transform])
    assert(vector.length === 3 && vector.every(Number.isFinite));
  const matches = definitions.get(node.name) ?? [];
  return {
    name: node.name,
    triangles: node.indices.length / 3,
    behavior: node.behavior,
    definitions: matches,
    mapping: matches.length === 1 ? "unique" : matches.length ? "ambiguous" : "unmapped",
  };
});
const armorReferences = new Set();
function collect(value, field, output) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === field && typeof child === "string") output.add(child);
    collect(child, field, output);
  }
}
collect(unit.DamageParts, "armorClass", armorReferences);
const bulletNames = new Set();
collect(weapon, "bulletName", bulletNames);
const report = {
  sources,
  model: unit.model,
  nodeCount: nodes.length,
  triangleCount: nodes.reduce((sum, node) => sum + node.triangles, 0),
  mappingCounts: Object.fromEntries(
    ["unique", "ambiguous", "unmapped"].map((key) => [
      key,
      nodes.filter((node) => node.mapping === key).length,
    ]),
  ),
  missingArmorClasses: [...armorReferences].filter((name) => !Object.hasOwn(classes, name)),
  weaponBulletNames: [...bulletNames],
  nodes,
  limitations: [
    "Name correspondence is not verified native inheritance or layer ordering.",
    "Archive version and active patch precedence still require verification.",
    "Full native armor-hit evaluation is not implemented; numeric ballistic subroutines are checked separately.",
  ],
};
await writeFile(join(directory, "audit.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, sources: undefined, nodes: undefined }, null, 2));
