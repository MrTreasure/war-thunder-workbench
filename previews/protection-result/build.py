import hashlib
import io
import html as html_utils
import json
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

source, output = map(Path, sys.argv[1:3])
here = Path(__file__).resolve().parent
output.mkdir(parents=True, exist_ok=True)
emitted = []

def asset(prefix, ext, data):
    name = f'{prefix}.{hashlib.sha256(data).hexdigest()[:16]}.{ext}'
    (output / name).write_bytes(data)
    emitted.append(name)
    return name

manifest = {}
data_root = here.parent.parent / 'data'
garage_archives = {}

def pack_garage(config_name, glb_path, prefix, entry, label, contents):
    config = json.loads((data_root / config_name).read_text())
    glb = glb_path.read_bytes()
    assert len(glb) == config['bytes']
    assert hashlib.sha256(glb).hexdigest() == config['sha256']
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(zipfile.ZipInfo(entry, (1980,1,1,0,0,0)), glb, compress_type=zipfile.ZIP_DEFLATED)
    data = packed.getvalue()
    assert len(data) < 25 * 1024 * 1024
    name = asset(prefix, 'zip', data)
    manifest[name] = {'size': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'label': label, 'contents': contents}
    return config, name

for config_name, glb_path, label in (
    ('protection-garage.json', Path(sys.argv[7]), '原始车库 · 高级载具展位'),
    ('protection-garage-regular.json', Path(sys.argv[9]), '原始车库 · 普通载具展位'),
):
    settings, name = pack_garage(config_name, glb_path, 'garage', 'garage.glb', label, '车库展位模型与贴图')
    garage_archives[settings['place']] = name
_, garage_environment = pack_garage('protection-garage-environment.json', Path(sys.argv[10]), 'garage-environment', 'environment.glb',
                                    '原始车库 · 地形与远景', '地形、地表材质与远景模型')

worker_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'analysis-worker.js'), '--bundle', '--minify', '--format=iife'])
worker_name = asset('analysis-worker', 'js', worker_bundle)
load_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'load-worker.js'), '--bundle', '--minify', '--format=iife'])
load_name = asset('load-worker', 'js', load_bundle)
native_registry_bytes = (here.parent.parent / 'data/protection-native-registry.json').read_bytes()
native_registry = json.loads(native_registry_bytes)
site_settings = json.loads((here.parent.parent / 'data/protection-site.json').read_text())
api_prefix = os.environ.get('WT_PROTECTION_API_PREFIX', site_settings['apiPrefix'])
if api_prefix not in (site_settings['apiPrefix'], site_settings['previewApiPrefix']):
    raise ValueError('Unsupported protection API prefix')
require_access = True
public_registry = json.loads(native_registry_bytes)
def walk_records(value):
    if isinstance(value, dict):
        if isinstance(value.get('id'), str) and isinstance(value.get('premium'), bool):
            yield value
        for child in value.values():
            yield from walk_records(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk_records(child)

ground = json.loads((data_root / 'trees.json').read_text())['trees']['ground']
vehicle_places = {(country, unit['id']): 'tank_premium' if unit['premium'] else 'tank'
                  for country, tree in ground.items() for unit in walk_records(tree)}
for vehicle_id, target in public_registry['targets'].items():
    target['garagePlace'] = vehicle_places[(target['country'], vehicle_id)]

private_targets = {}
if require_access:
    for vehicle_id, target in public_registry['targets'].items():
        target.pop('data', None)
        assert target.get('parameterResource'), 'Encrypted vehicle parameters are required'
    private_output = output.parent / (output.name + '-private-targets')
    private_output.mkdir(exist_ok=True)
    for vehicle_id, target in public_registry['targets'].items():
        body = (here.parent.parent / 'artifacts/private-native-browser/access-metadata' / (vehicle_id + '.json')).read_bytes()
        metadata = json.loads(body)
        assert metadata['plaintextSha256'] == target['dataSha256'] and metadata['resource']['name'] == target['parameterResource'], 'Stale parameter access metadata'
        (private_output / (vehicle_id + '.json')).write_bytes(body)
wasm_path = Path(sys.argv[8])
wasm_bytes = wasm_path.read_bytes()
wasm_build = json.loads(wasm_path.with_name('decoder-build.json').read_text())
wasm_sources = here.parent.parent / 'tools/protection-wasm'
source_files = sorted(['Cargo.toml', 'Cargo.lock', 'src/lib.rs'] + ['vendor/' + path.name for path in (wasm_sources / 'vendor').iterdir() if path.is_file()])
source_hash = hashlib.sha256()
for name in source_files:
    source_hash.update(name.encode() + b'\0')
    source_hash.update((wasm_sources / name).read_bytes())
    source_hash.update(b'\0')
assert source_hash.hexdigest() == wasm_build['sourceSha256'], 'Stale WASM source'
assert hashlib.sha256(wasm_bytes).hexdigest() == wasm_build['sha256'], 'Stale WASM binary'
wasm_name = asset('native-decoder', 'wasm', wasm_bytes)
manifest[wasm_name] = {'size': len(wasm_bytes), 'sha256': hashlib.sha256(wasm_bytes).hexdigest(), 'label': '原始资源 WASM 解码器', 'contents': 'GRP、DDSx、碰撞与材质解析'}
manifest.update(native_registry['resources'])
native_client = os.environ.get('WT_NATIVE_CLIENT')
existing_resources = os.environ.get('WT_NATIVE_RESOURCES')
if bool(native_client) == bool(existing_resources):
    raise RuntimeError('Specify WT_NATIVE_CLIENT or WT_NATIVE_RESOURCES for verified resource slices')
(output / 'resources').mkdir(exist_ok=True)
for name, resource in native_registry['resources'].items():
    destination = output / 'resources' / name
    existing = None
    if resource.get('kind') == 'parameters':
        existing = here.parent.parent / 'artifacts/private-native-browser/encrypted-parameters' / name
        payload = existing.read_bytes()
    elif existing_resources:
        existing = Path(existing_resources) / name
        payload = existing.read_bytes()
    else:
        with (Path(native_client) / resource['path']).open('rb') as raw:
            raw.seek(resource['offset'])
            payload = raw.read(resource['size'])
    assert len(payload) == resource['size'] and hashlib.sha256(payload).hexdigest() == resource['sha256'], 'Original resource changed: ' + name
    assert len(payload) <= 25 * 1024 * 1024
    if existing and not destination.exists() and existing.stat().st_dev == destination.parent.stat().st_dev:
        destination.hardlink_to(existing)
    elif not destination.exists() or not existing or not destination.samefile(existing):
        destination.write_bytes(payload)
    emitted.append('resources/' + name)
license_text = (here.parent.parent / 'tools/protection-wasm/vendor/LICENSE-MIT').read_text()
native_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'native-worker.js'), '--bundle', '--minify', '--format=iife'])
native_name = asset('native-worker', 'js', ('/*! WASM decoder includes wt-unpack / wt-formats; MIT OR Apache-2.0.\n' + license_text.replace('*/', '* /') + '\n*/\n').encode() + native_bundle)
injection = output / 'build-inputs.mjs'
injection.write_text('export const MODEL_ASSETS=' + json.dumps(manifest, separators=(',', ':')) + ';\nexport const NATIVE_REGISTRY=' + json.dumps(public_registry, separators=(',', ':')) + ';\n')
try:
    bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'viewer.js'), '--bundle', '--minify', '--format=iife', '--legal-comments=inline', '--inject:' + str(injection), '--define:PROTECTION_ACCESS_REQUIRED=' + ('true' if require_access else 'false'), '--define:PROTECTION_API_PREFIX=' + json.dumps(api_prefix), '--define:NATIVE_WORKER_FILE=' + json.dumps('./' + native_name), '--define:NATIVE_WASM_FILE=' + json.dumps(wasm_name), '--define:LOAD_WORKER_FILE=' + json.dumps('./' + load_name), '--define:ANALYSIS_WORKER_FILE=' + json.dumps('./' + worker_name), '--define:GARAGE_ARCHIVES=' + json.dumps(garage_archives), '--define:GARAGE_ENVIRONMENT_FILE=' + json.dumps(garage_environment)])
finally:
    injection.unlink(missing_ok=True)
viewer = asset('viewer', 'js', bundle)
html = (here / 'index.html').read_text().replace('</style>', '\n'.join((here / name).read_text() for name in ('game-panel.css', 'resource-panel.css')) + '</style>')
default_target = native_registry['targets'][native_registry['defaultVehicleId']]
html = html.replace('豹 2A4', html_utils.escape(default_target['name'])).replace('germ_leopard_2a4', default_target['id'])
if require_access:
    html = html.replace('href="../"', 'href="' + html_utils.escape(site_settings['workbenchUrl'] + '#/weakpoints', quote=True) + '"').replace('防护分析 — ', '击毁分析 — ')
font = asset('font', 'ttf', (here.parent.parent / 'src/assets/FiraSansCondensed-Regular.ttf').read_bytes())
html = html.replace('<style>', '<style>@font-face{font-family:"Fira Sans Condensed";src:url("./' + font + '") format("truetype");font-display:swap}')
html = re.sub(r'<style>(.*?)</style>', lambda match: '<link rel="stylesheet" href="./' + asset('panel','css',match[1].encode()) + '">', html, flags=re.S)
poster_script = (here / 'loading-poster.js').read_text().replace('__TARGET_IDS__', json.dumps(list(native_registry['targets']), separators=(',', ':'))).replace('__DEFAULT_TARGET_ID__', json.dumps(default_target['id']))
poster_asset = asset('loading-poster', 'js', poster_script.encode())
html = html.replace('</head>', f'<script defer src="./{poster_asset}"></script></head>')
html = re.sub(r'<script(?: id="logic")?>(.*?)</script>', lambda match: '<script defer src="./' + asset('panel','js',match[1].encode()) + '"></script>', html, flags=re.S)
(output / 'index.html').write_text(html.replace('</html>', f'<script defer src="./{viewer}"></script></html>'))
emitted.append('index.html')
report = {'schema': 1, 'git': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=here, text=True).strip(),
          'accessRequired': require_access, 'apiPrefix': api_prefix,
          'sourceDataSha256': hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest() if len(sys.argv) > 3 else None,
          'nativeRegistrySha256': hashlib.sha256(native_registry_bytes).hexdigest(),
          'files': [
    {'name': name, 'bytes': (output / name).stat().st_size,
     'sha256': hashlib.sha256((output / name).read_bytes()).hexdigest()}
    for name in emitted
]}
(output.parent / (output.name + '-manifest.json')).write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps({'targets': list(native_registry['targets']), 'nativeResources': len(native_registry['resources']), 'wasmBytes': len(wasm_bytes), 'garageEnvironmentBytes': manifest[garage_environment]['size']}))
