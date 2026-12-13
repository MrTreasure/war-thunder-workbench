import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  HEATMAP_BOUNDS_TOLERANCE_M,
  isHeatmapWorldBounds,
  projectHeatmapImage,
} from "../src/map-heatmap-projection.ts";
import { normalizeDatamineMap, parserVersion } from "./collect-datamine-maps.mjs";
import { confirmedHeatmapPlacement } from "../src/map-heatmap-alignment.ts";

const load = async (file) =>
  JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), "utf8"));
const [audit, ground, heatmaps] = await Promise.all([
  load("map-datamine-projections.json"),
  load("ground-maps.json"),
  load("map-heatmaps.json"),
]);

assert.equal(
  projectHeatmapImage(
    [
      [0.0001, 0],
      [100, 100],
    ],
    [
      [0, 0],
      [100, 100],
    ],
  ).status,
  "known",
);
assert.equal(
  projectHeatmapImage(
    [
      [0.002, 0],
      [100, 100],
    ],
    [
      [0, 0],
      [100, 100],
    ],
  ).status,
  "mismatch",
);

assert.deepEqual(
  projectHeatmapImage(
    [
      [20, -40],
      [80, 20],
    ],
    [
      [10, -100],
      [110, 100],
    ],
    { width: 1000, height: 500 },
  ),
  {
    status: "mismatch",
    reason: null,
    rect: { x: 100, y: 200, width: 600, height: 150 },
  },
);
assert.deepEqual(
  projectHeatmapImage(
    [
      [-90, -300],
      [210, 200],
    ],
    [
      [10, -100],
      [110, 100],
    ],
  ).rect,
  { x: -1000, y: -500, width: 3000, height: 2500 },
);
assert.deepEqual(
  projectHeatmapImage(
    [
      [20, 50],
      [40, 100],
    ],
    [
      [0, 0],
      [100, 100],
    ],
  ).rect,
  { x: 200, y: 0, width: 200, height: 500 },
);
assert.deepEqual(
  projectHeatmapImage(
    [
      [20, 0],
      [40, 50],
    ],
    [
      [0, 0],
      [100, 100],
    ],
  ).rect,
  { x: 200, y: 500, width: 200, height: 500 },
);
assert.deepEqual(
  projectHeatmapImage(
    [
      [1024, 1024],
      [3072, 3072],
    ],
    [
      [1024, 1024],
      [3072, 3072],
    ],
  ),
  { status: "known", reason: null, rect: { x: 0, y: 0, width: 1000, height: 1000 } },
);
for (const bounds of [
  null,
  undefined,
  [],
  [[0, 0]],
  [
    [0, 0],
    [0, 10],
  ],
  [
    [10, 0],
    [0, 10],
  ],
  [
    [0, 0],
    [10, Infinity],
  ],
  [
    [0, NaN],
    [10, 10],
  ],
  [
    [0, 0],
    ["10", 10],
  ],
  [
    [-Number.MAX_VALUE, 0],
    [Number.MAX_VALUE, 1],
  ],
  [
    [0, 0, 1],
    [1, 1],
  ],
]) {
  assert.equal(isHeatmapWorldBounds(bounds), false);
  assert.equal(
    projectHeatmapImage(bounds, [
      [0, 0],
      [1, 1],
    ]).rect,
    null,
  );
  assert.equal(
    projectHeatmapImage(
      [
        [0, 0],
        [1, 1],
      ],
      bounds,
    ).rect,
    null,
  );
}
for (const viewport of [
  { width: 0, height: 100 },
  { width: 100, height: NaN },
  { width: -1, height: 100 },
])
  assert.equal(
    projectHeatmapImage(
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0, 0],
        [1, 1],
      ],
      viewport,
    ).rect,
    null,
  );
assert.equal(
  projectHeatmapImage(
    [
      [0, 0],
      [Number.MAX_VALUE, 1],
    ],
    [
      [0, 0],
      [Number.MIN_VALUE, 1],
    ],
  ).reason,
  "invalid-projection",
);
const missing = normalizeDatamineMap(
  "synthetic",
  {
    bounds: [
      [0, 0],
      [1, 1],
    ],
  },
  {},
  null,
);
assert.equal(missing.configurationComparison, "unavailable");
assert.equal(missing.textureBounds, null);
assert.equal(missing.tankGridSteps, null);
const zero = normalizeDatamineMap(
  "synthetic",
  {
    bounds: [
      [0, 0],
      [1, 1],
    ],
  },
  { tankMapCoord0: [0, 0], tankMapCoord1: [1, 1], tankGridSteps: [0.1, 0.1] },
  null,
);
assert.deepEqual(zero.tankMapCoord0, [0, 0]);
assert.equal(zero.configurationComparison, "matching");
assert.equal(zero.heatmapAlignment.visuallyConfirmed, false);

assert.equal(audit.schemaVersion, 1);
assert.match(audit.commit, /^[a-f0-9]{40}$/);
assert.equal(audit.repository, "gszabi99/War-Thunder-Datamine");
assert.equal(audit.parserVersion, parserVersion);
assert.equal(audit.coordinateSystem, "world-xz-positive-z-up");
assert.deepEqual(Object.keys(audit.maps).sort(), Object.keys(heatmaps.maps).sort());
const approved = audit.maps.avg_american_valley;
const approvedImage = heatmaps.maps.avg_american_valley.sha256;
const approvedPlacement = (
  image = approvedImage,
  source = approved.source,
  sourceBounds = approved.textureBounds,
  targetBounds = approved.canonicalBounds,
) => confirmedHeatmapPlacement("avg_american_valley", image, source, sourceBounds, targetBounds);
assert.equal(approvedPlacement()?.mode, "datamine-bounds");
assert.equal(approvedPlacement()?.confirmedAt, "2026-12-03");
assert.equal(approvedPlacement("0".repeat(64)), null);
assert.equal(
  approvedPlacement(approvedImage, { ...approved.source, commit: "0".repeat(40) }),
  null,
);
assert.equal(
  approvedPlacement(approvedImage, { ...approved.source, sha256: "0".repeat(64) }),
  null,
);
assert.equal(
  approvedPlacement(approvedImage, approved.source, [
    [0, 0],
    [1, 1],
  ]),
  null,
);
assert.equal(
  approvedPlacement(approvedImage, approved.source, approved.textureBounds, [
    [0, 0],
    [1, 1],
  ]),
  null,
);
assert.equal(
  confirmedHeatmapPlacement(
    "unconfirmed",
    approvedImage,
    approved.source,
    approved.textureBounds,
    approved.canonicalBounds,
  ),
  null,
);
const counts = { matching: 0, different: 0, unavailable: 0 };
for (const [mapId, record] of Object.entries(audit.maps)) {
  assert.equal(record.mapId, mapId);
  assert.equal(record.comparisonToleranceM, HEATMAP_BOUNDS_TOLERANCE_M);
  const canonical = ground.maps.find((map) => map.id === mapId);
  assert.deepEqual(
    record.canonicalBounds,
    isHeatmapWorldBounds(canonical?.bounds) ? canonical.bounds : null,
  );
  const expected = normalizeDatamineMap(mapId, canonical, record, record.source);
  for (const key of [
    "status",
    "configurationComparison",
    "textureBounds",
    "tankMapCoord0",
    "tankMapCoord1",
    "tankGridSteps",
    "heatmapAlignment",
  ])
    assert.deepEqual(record[key], expected[key], `${mapId}: ${key}`);
  if (record.source) assert.equal(record.reason, expected.reason);
  else assert.equal(record.reason, "level-not-found");
  const source = record.source ?? record.missingSource;
  assert.equal(source.repository, audit.repository);
  assert.equal(source.commit, audit.commit);
  assert.equal(source.path, `aces.vromfs.bin_u/levels/${mapId}.blkx`);
  assert.equal(
    source.url,
    `https://raw.githubusercontent.com/${audit.repository}/${audit.commit}/${source.path}`,
  );
  assert.equal(source.parserVersion, parserVersion);
  assert(Number.isFinite(Date.parse(source.checkedAt)));
  if (record.source) {
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert(Number.isSafeInteger(source.bytes) && source.bytes > 0);
  } else {
    assert.equal(source.httpStatus, 404);
    assert.equal(source.sha256, null);
    assert.equal(source.bytes, null);
  }
  counts[record.configurationComparison]++;
}
console.log(`Datamine map projection checks passed: ${JSON.stringify(counts)}`);
