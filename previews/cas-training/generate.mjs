import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { write } from './blk.mjs';
import { parse } from './blk.mjs';
import { encodeMissionTransport, restoreTransportNames, withoutTriggerComments } from './transport.mjs';
import assert from 'node:assert/strict';
import { createMission, presets } from './mission.mjs';
import { createRoomMission } from './room-core.mjs';
export { createMission, presets };

const here = dirname(fileURLToPath(import.meta.url));
export async function normalizePlan(plan, planPath) {
  const source = plan.nativeSources.find(item => item.file.endsWith('template_japan_dom_arcade.blkx'));
  if (!source) throw new Error('Missing native spawn geometry source');
  const sourcePath = resolve(source.file), bytes = await readFile(sourcePath);
  if (createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('Native geometry source hash mismatch');
  const native = JSON.parse(bytes), areas = native.areas;
  const point = (name, team) => {
    const entry = areas[name];
    if (!entry?.tm || entry.tm.length !== 4) throw new Error(`Missing native anchor ${name}`);
    return { id: name, team, position: entry.tm[3], headingDeg: Math.atan2(entry.tm[0][2], entry.tm[0][0]) * 180 / Math.PI,
      provenance: { sourceURL: source.url, sourceSha256: source.sha256, area: name } };
  };
  const groundSpawns = [];
  for (const team of [1, 2]) for (let n = 0; n < 16; n++) {
    groundSpawns.push(point(`t${team}_tankSpawn0${n % 2 + 1}_zone${String(Math.floor(n / 2) + 1).padStart(2, '0')}`, team));
  }
  const objective = plan.objectives.find(item => item.id === plan.focusObjective);
  if (!objective) throw new Error('Missing focus objective');
  const tacticalObjectives = [['A', 'dom_capture_area_01_arcade'], ['C', 'dom_capture_area_03_arcade']].map(([id, name]) => {
    const entry = areas[name];
    if (!entry?.tm || entry.type !== 'Cylinder') throw new Error(`Missing native tactical anchor ${name}`);
    return { id, position: entry.tm[3], radius: Math.hypot(...entry.tm[0]), halfHeight: Math.hypot(...entry.tm[1]),
      provenance: { sourceURL: source.url, sourceSha256: source.sha256, area: name } };
  });
  return { ...plan, objective, groundSpawns,
    tacticalObjectives,
    lanes: plan.lanes.map(lane => ({ ...lane, pauseSeconds: 7,
      checkpoints: lane.points.map((position, index) => ({ position, radius: index === lane.points.length - 1 ? Math.min(45, objective.radius - 5) : 35,
        provenance: { source: index === 0 ? lane.nativeSpawnArea : objective.provenance, basis: 'Native authored endpoint, not decoded replay Y' } })),
    })),
    defenseSpawns: [1, 2].flatMap(team => [point(`t${team}_tankSpawn02_zone16`, team), point(`t${team}_tankSpawn01_zone16`, team)]),
    sourcePlan: basename(planPath),
  };
}

export async function build(scenePath, output) {
  const sceneBytes = await readFile(scenePath), plan = JSON.parse(sceneBytes);
  const scene = plan.focusObjective ? await normalizePlan(plan, scenePath) : plan;
  const configs = JSON.parse(await readFile(resolve(here, 'data/units.json')));
  await mkdir(output, { recursive: true });
  const results = [];
  for (const name of Object.keys(presets)) {
    const result = createRoomMission(scene, configs, name), canonical = parse(write(result.nodes));
    const transport = encodeMissionTransport(canonical), content = transport.content, file = `cas-japan-${name}.blk`;
    assert.deepEqual(restoreTransportNames(parse(content), transport.aliases), withoutTriggerComments(canonical));
    assert(Buffer.byteLength(content) <= 506975, 'Japan CAS transport exceeds the conservative size of an accepted task; not a proven server maximum');
    const entry = { ...result.manifest, file, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), scenarioSha256: createHash('sha256').update(sceneBytes).digest('hex'), scenarioFile: basename(scenePath), transportAliases: transport.aliases, transportGameplayRoundtrip: true, transportTargetBytes: 506975 };
    await writeFile(resolve(output, file), content, { mode: 0o644 });
    await writeFile(resolve(output, `${file}.txt`), content, { mode: 0o644 });
    await writeFile(resolve(output, `${file}.manifest.json`), `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o644 });
    results.push(entry);
  }
  await writeFile(resolve(output, 'build-manifest.json'), `${JSON.stringify({ schema: 1, builtAt: new Date().toISOString(), candidates: results }, null, 2)}\n`, { mode: 0o644 });
  await writeFile(resolve(output, 'README-zh-CN.txt'), await readFile(resolve(here, 'USER-README.txt')), { mode: 0o644 });
  return results;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scenePath = process.argv[2] ?? resolve(here, 'data/japan-scene.json');
  const output = process.argv[3] ?? resolve(here, '../../artifacts/private-cas-ai-research/cas-build/output');
  const built = await build(resolve(scenePath), resolve(output));
  console.log(JSON.stringify(built.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })), null, 2));
}
