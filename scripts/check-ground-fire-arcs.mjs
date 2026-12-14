import assert from "node:assert/strict";
const pair = (value) =>
  value === null || (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite));
export function checkGroundFireArcRecord(record, id) {
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.sourceKind, "datamine");
  assert.equal(record.vehicleId, id);
  assert.match(record.commit, /^[a-f0-9]{40}$/u);
  assert.match(record.gameVersion, /^\d+\.\d+\.\d+\.\d+$/u);
  assert.equal(record.angleUnit, "degrees");
  assert.equal(record.coordinateBasis, "source-node-local");
  assert.equal(record.runtimeComposition, "not-resolved");
  assert(["available", "not_provided", "source_absent"].includes(record.status));
  assert(["available", "not_provided", "source_absent"].includes(record.baseStatus));
  if (record.status === "source_absent") {
    assert.equal(record.source, null);
    assert.equal(record.weapons.length, 0);
  } else {
    const source = record.source;
    assert(source);
    assert.equal(source.path, `aces.vromfs.bin_u/gamedata/units/tankmodels/${id}.blkx`);
    assert.equal(
      source.url,
      `https://github.com/gszabi99/War-Thunder-Datamine/blob/${record.commit}/${source.path}`,
    );
    assert(source.bytes > 0);
    assert.match(source.sha256, /^[a-f0-9]{64}$/u);
    assert.match(source.gitBlobSha1, /^[a-f0-9]{40}$/u);
    assert(Number.isFinite(Date.parse(source.checkedAt)));
  }
  for (const weapons of [record.weapons, ...record.variants.map((variant) => variant.weapons)]) {
    assert.equal(new Set(weapons.map((weapon) => weapon.id)).size, weapons.length);
    for (const weapon of weapons) {
      assert(pair(weapon.limits.yaw));
      assert(pair(weapon.limits.pitch));
      assert.match(weapon.sourcePointer, /^\/(?:commonWeapons|modifications)\//u);
      for (const row of weapon.limitsTable) {
        assert(row.id);
        assert(pair(row.yaw) && row.yaw);
        assert(pair(row.pitch) && row.pitch);
      }
    }
  }
}
export function checkGroundFireArcsInCatalog(catalog, details) {
  let checked = 0;
  for (const tree of Object.values(catalog.trees.ground || {}))
    for (const rank of tree?.ranks || [])
      for (const node of [...rank.research, ...rank.special])
        for (const unit of node.members) {
          const source = details.vehicles[unit.id]?.groundFireArcs;
          if (!source) {
            assert.equal(unit.groundFireArcs, undefined);
            continue;
          }
          checkGroundFireArcRecord(unit.groundFireArcs, unit.id);
          assert.deepEqual(unit.groundFireArcs, source);
          assert.equal(
            unit.wikiDetails?.groundFireArcs,
            undefined,
            "Datamine source must not be duplicated inside Wiki details",
          );
          checked++;
        }
  console.log(`Ground fire arcs validated in catalog: ${checked} vehicles`);
}
