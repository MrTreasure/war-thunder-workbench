import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGameStrings, vehicleInfo, weaponName } from '../docs/replay-sandbox-preview/catalog.mjs';
import { tankRounds } from '../docs/replay-sandbox-preview/reconstruction.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const research = resolve(root, 'artifacts/private-replay-sandbox');
const upstream = resolve(research, 'source/wrpl-inspector');
const iconStage = '/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/assets';
const output = resolve(process.argv[2] || resolve(root, 'dist/assets'));
const source = await mkdtemp(join(tmpdir(), 'wt-replay-source-'));
const origin = '/war-thunder-trees/assets/';
const pinned = 'ebc32040953720c9487384f4821e4b912342aeba';
const env = { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0', GOWORK: 'off' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async file => JSON.parse(await readFile(resolve(root, file), 'utf8'));
const run = (program, args) => execFileSync(program, args, { cwd: source, env, encoding: 'utf8' });
async function put(name, suffix, bytes) {
  const filename = `${name}.${sha(bytes).slice(0, 16)}.${suffix}`;
  await writeFile(resolve(output, filename), bytes);
  return origin + filename;
}

try {
  await mkdir(output, { recursive: true });
  for (const file of ['go.mod', 'go.sum', 'LICENSE']) await copyFile(resolve(upstream, file), resolve(source, file));
  await cp(resolve(upstream, 'wrpl'), resolve(source, 'wrpl'), { recursive: true, filter: file => !basename(file).startsWith('.') });
  for (const file of ['ground.go', 'browser_js.go']) await copyFile(resolve(research, 'source', file), resolve(source, file));
  await copyFile(resolve(root, 'docs/replay-sandbox-preview/browser-events.go'), resolve(source, 'browser-events.go'));
  let extract = await readFile(resolve(research, 'source/extract.go'), 'utf8');
  assert.match(extract, /func main\(\) \{[^]*?\n\}\n\nfunc extract\(/u);
  for (const hook of ['var kills []event', 'if diagnostics && message.CurrentTime >= zoneCheckAfter {', 'out["final"] = extractFinalResults(', 'names := map[int]string{}', 'teams[index] = int(player.Team)']) {
    assert.equal(extract.split(hook).length, 2, `Replay decoder hook changed: ${hook}`);
  }
  extract = extract.replace(/^\s+"(?:os|path\/filepath)"\n/gmu, '')
    .replace(/func main\(\) \{[^]*?\n\}\n\nfunc extract\(/u, 'func main() { browserEntry() }\n\nfunc extract(')
    .replace('var kills []event', 'var kills []event\n\tevents := make([]browserEvent, 0)\n\tseenEvents := map[browserEvent]bool{}')
    .replace('if diagnostics && message.CurrentTime >= zoneCheckAfter {', `if !diagnostics && len(events) < 20000 {
      if item, ok := decodeBrowserEvent(&message, &ecs.Mgr); ok && !seenEvents[item] {
        seenEvents[item] = true
        events = append(events, item)
      }
    }
    if diagnostics && message.CurrentTime >= zoneCheckAfter {`)
    .replace('names := map[int]string{}', 'names := map[int]string{}\n\tfocusKeys := map[int]string{}')
    .replace('teams[index] = int(player.Team)', 'teams[index] = int(player.Team)\n\t\t\tif player.Uid.Player_id != 0 { focusKeys[index] = browserFocusKey(session, player.Uid.Player_id) }')
    .replace('out["final"] = extractFinalResults(', 'out["events"] = events\n\t\tout["focusKeys"] = focusKeys\n\t\tout["final"] = extractFinalResults(');
  await writeFile(resolve(source, 'extract.go'), extract);
  run('go', ['mod', 'vendor']);
  const buildArgs = ['build', '-mod=vendor', '-trimpath', '-ldflags=-s -w', '-o', 'parser.wasm', 'extract.go', 'ground.go', 'browser_js.go', 'browser-events.go'];
  const toolchain = run('go', ['version']).trim();
  run('go', buildArgs);
  const wasm = await put('replay-decoder', 'wasm', await readFile(resolve(source, 'parser.wasm')));
  const dictionary = await readFile(resolve(upstream, 'data/ecshashes.json'));
  const runtime = await readFile(resolve(run('go', ['env', 'GOROOT']).trim(), 'lib/wasm/wasm_exec.js'));
  const decoder = { wasm, runtime: await put('replay-runtime', 'js', runtime), dictionary: await put('replay-dictionary', 'txt', dictionary) };
  await writeFile(resolve(source, 'dictionary.json'), dictionary);
  await writeFile(resolve(source, 'wasm_exec.js'), runtime);
  await copyFile(resolve(run('go', ['env', 'GOROOT']).trim(), 'LICENSE'), resolve(source, 'GO-LICENSE'));
  await writeFile(resolve(source, 'README.txt'), [
    'War Thunder Workbench browser replay decoder',
    'Decoder source: GNU Affero General Public License v3 (LICENSE). Vendored dependencies retain their licenses.',
    `Upstream: https://github.com/maxsupermanhd/wrpl-inspector/tree/${pinned}`,
    `Toolchain: ${toolchain}`, `Build: GOOS=js GOARCH=wasm CGO_ENABLED=0 GOWORK=off go ${buildArgs.map(arg => arg.includes(' ') ? `'${arg}'` : arg).join(' ')}`,
    `Expected SHA-256: ${sha(await readFile(resolve(source, 'parser.wasm')))}`, '',
  ].join('\n'));
  run('zip', ['-q', '-r', '-X', 'source.zip', 'README.txt', 'LICENSE', 'GO-LICENSE', 'go.mod', 'go.sum', 'extract.go', 'ground.go', 'browser_js.go', 'browser-events.go', 'wrpl', 'vendor', 'dictionary.json', 'wasm_exec.js']);
  const sourceURL = await put('replay-decoder-source', 'zip', await readFile(resolve(source, 'source.zip')));

  const { maps } = await json('data/ground-maps.json');
  const layouts = Object.create(null);
  for (const map of maps) for (const layout of map.layouts) {
    if (!map.bounds || !map.base?.url || !map.base.fallbackUrl ||
        (layout.crop !== null && !Array.isArray(layout.crop)) || !map.level_source) continue;
    assert(!Object.hasOwn(layouts, layout.source), layout.source);
    const marks = [...new Map(layout.marks.filter(mark => (mark.kind === 'spawn' && [1, 2].includes(mark.team)) ||
      (mark.kind === 'capture' && /^[ABC]$/u.test(mark.label))).map(mark => [
      `${mark.kind}/${mark.team}/${mark.x}/${mark.y}`, { kind: mark.kind,
        icon: mark.kind === 'spawn' ? (mark.team === 1 ? 'spawn_ally' : 'spawn_enemy') : mark.label,
        x: mark.x, y: mark.y, team: mark.team },
    ])).values()];
    const [[minX, minZ], [maxX, maxZ]] = map.bounds;
    layouts[layout.source] = { id: layout.id, level: map.level_source.replace(/\.blk$/u, '.bin'), bounds: map.bounds,
      fallbackImage: map.base.fallbackUrl, map: { name: map.name, mode: layout.name, crop: layout.crop ?? [0, 0, 1, 1],
        image: map.base.url, marks, spanMeters: [maxX - minX, maxZ - minZ] } };
  }
  const { vehicles: localized } = await json('data/localization.json');
  const { trees } = await json('data/trees.json');
  const settings = await json('data/catalog-settings.json');
  const units = readGameStrings(await readFile(resolve(research, 'client-evidence/units.csv'), 'utf8'));
  const weaponStrings = readGameStrings(await readFile(resolve(research, 'client-evidence/units_weaponry.csv'), 'utf8'));
  const weapons = Object.create(null);
  for (const key of weaponStrings.keys()) {
    const id = key.replace(/^(?:weapons|bullets)\//u, '').replace(/\/name$/u, '');
    if (!/^[a-z0-9_.-]{1,128}$/u.test(id)) continue;
    const name = weaponName(id, weaponStrings);
    if (name && name.length <= 160) weapons[id] = name;
  }
  const rounds = Object.fromEntries(tankRounds((await json('data/protection-ammunition.json')).shells));
  const vehicles = Object.create(null);
  const roles = new Map();
  for (const [category, nations] of Object.entries(trees)) for (const [country, nation] of Object.entries(nations)) {
    for (const rank of nation?.ranks ?? []) for (const group of [...rank.research, ...rank.special]) {
      for (const member of group.members ?? []) {
        const key = member.id.toLowerCase();
        if (Object.hasOwn(vehicles, key)) continue;
        roles.set(key, category === 'helicopters' ? 'helicopter' : member.role);
        const { name, icon, short } = vehicleInfo(key, units, localized, roles, ['aviation', 'helicopters'].includes(category));
        if (!name || !short || name.length > 128 || short.length > 128) continue;
        const image = settings.vehicleMediaOverrides[key]?.imageUrl ?? settings.vehicleImageTemplate.replace('{id}', encodeURIComponent(key));
        const rating = Number(category === 'aviation' ? member.br?.trb : member.br?.rb);
        vehicles[key] = { short, card: { name, icon, country: settings.countries[country] ?? null,
          category: settings.categories[category] ?? null, rank: rank.rank ?? null,
          br: Number.isFinite(rating) && rating >= 1 && rating <= 20 ? rating : null,
          image: /^https:\/\/static\.encyclopedia\.warthunder\.com\/images\/[a-z0-9_%-]+\.png$/iu.test(image) ? image : null } };
      }
    }
  }
  const { iconProof } = await json('artifacts/private-replay-sandbox/proof.json');
  const available = await readdir(iconStage);
  const icons = {};
  for (const [key, proof] of Object.entries(iconProof)) {
    const file = available.find(name => name.startsWith('replay-') && name.includes(`.${proof.sha256.slice(0, 16)}.`));
    assert(file && sha(await readFile(resolve(iconStage, file))) === proof.sha256, `Missing verified replay icon: ${key}`);
    icons[key] = origin + file;
  }
  const { awards, files } = await json('artifacts/private-replay-sandbox/award-icons/evidence.json');
  const awardIcons = Object.fromEntries(Object.entries(awards).flatMap(([award, layers]) => {
    const resolved = layers.map(({ file, box }) => {
      const name = `award-${file.replace(/\.avif$/u, '')}`;
      const url = icons[name];
      return url && iconProof[name]?.sha256 === files[file]?.sha256 ? { src: `../assets/${basename(url)}`, box } : null;
    });
    return resolved.every(Boolean) ? [[award, resolved]] : [];
  }));
  const catalogue = { decoder, sourceURL, layouts, vehicles, weapons, rounds, icons, awardIcons };
  console.log(basename(await put('replay-catalog', 'js', `export default ${JSON.stringify(catalogue)};\n`)));
} finally {
  await rm(source, { recursive: true, force: true });
}
