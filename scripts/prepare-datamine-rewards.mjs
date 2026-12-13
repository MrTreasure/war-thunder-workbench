import assert from "node:assert/strict";

export function validateDatamineRewards(data) {
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.parserVersion, "datamine-rewards-v1");
  assert.match(data.commit, /^[a-f0-9]{40}$/);
  assert.match(data.version, /^\d+\.\d+\.\d+\.\d+$/);
  assert(Number.isFinite(Date.parse(data.checkedAt)));
  assert.equal(data.sources.length, 8);
  for (const source of data.sources) {
    assert.equal(source.commit, data.commit);
    assert.equal(source.repository, "gszabi99/War-Thunder-Datamine");
    assert.equal(
      source.url,
      `https://raw.githubusercontent.com/${source.repository}/${data.commit}/${source.path}`,
    );
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert(Number.isSafeInteger(source.bytes) && source.bytes > 0);
    assert(Number.isFinite(Date.parse(source.checkedAt)));
  }
  const percent = (value) => assert(Number.isSafeInteger(value) && value >= 0 && value <= 10000);
  for (const [id, row] of Object.entries(data.vehicles)) {
    assert(["available", "not_present"].includes(row.status));
    if (row.status === "not_present") {
      assert.equal(row.premium, null);
      assert.equal(row.rp, null);
      assert.equal(row.sl, null);
      assert.equal(row.sourceId, null);
      continue;
    }
    assert.equal(row.sourceId.toLowerCase(), id.toLowerCase());
    assert.equal(typeof row.premium, "boolean");
    if (row.rp) {
      assert(Number.isFinite(row.rp.raw) && row.rp.raw >= 0);
      assert(Number.isFinite(row.rp.factor) && row.rp.factor > 0);
      percent(row.rp.percent);
      assert.equal(row.rp.percent, Math.floor(row.rp.raw * row.rp.factor * 100 + 0.5));
    }
    for (const mode of ["ab", "rb", "sb"])
      if (row.sl?.[mode]) {
        const value = row.sl[mode];
        for (const key of ["raw", "visual", "base", "factor"])
          assert(Number.isFinite(value[key]) && value[key] >= 0);
        percent(value.percent);
        assert.equal(value.percent, Math.floor(value.base * value.factor * 100 + 0.5));
      }
  }
}

export function attachDatamineRewards(unit, data) {
  const row = data.vehicles[unit.id] ?? {
    sourceId: null, status: "not_collected", premium: null, rp: null, sl: null,
  };
  unit.datamineRewards = {
    ...row,
    version: data.version,
    commit: data.commit,
    checkedAt: data.checkedAt,
    source: data.sources[1].url,
    sources: data.sources,
  };
}
