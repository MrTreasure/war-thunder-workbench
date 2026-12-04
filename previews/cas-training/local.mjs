import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { write, parse } from './blk.mjs';
import { createLocalMission } from './local-core.mjs';
export { createLocalMission };

export async function buildLocal(output) {
  const scene = JSON.parse(await readFile(new URL('./data/japan-scene.json', import.meta.url)));
  const configs = JSON.parse(await readFile(new URL('./data/units.json', import.meta.url)));
  await mkdir(output, { recursive: true });
  const items = [];
  for (const diagnostic of [false, true]) {
    const result = createLocalMission(scene, configs, 'standard', diagnostic), content = write(result.nodes);
    parse(content);
    const digest = createHash('sha256').update(content).digest('hex');
    const file = `cas-japan-solo-su30mkk${diagnostic ? '-movement-check' : '-standard'}.${digest.slice(0, 16)}.blk`;
    await writeFile(resolve(output, file), content, { mode: 0o644 });
    items.push({ file, sha256: digest, bytes: Buffer.byteLength(content), ...result.manifest });
  }
  await writeFile(resolve(output, 'manifest.json'), JSON.stringify({ schemaVersion: 1, items }, null, 2) + '\n');
  return items;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await buildLocal(resolve(process.argv[2] ?? 'artifacts/private-cas-ai-research/cas-build/local-output')), null, 2));
}
