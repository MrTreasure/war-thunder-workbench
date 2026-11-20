import concurrent.futures
import hashlib
import io
import html as html_utils
import json
import os
import re
import struct
import subprocess
import sys
import zipfile
from pathlib import Path

source, output = map(Path, sys.argv[1:3])
here = Path(__file__).resolve().parent
output.mkdir(parents=True, exist_ok=True)
analysis = json.loads(Path(sys.argv[3]).read_text())
from model_assets import exterior, motion_exterior
emitted = []

def asset(prefix, ext, data):
    name = f'{prefix}.{hashlib.sha256(data).hexdigest()[:16]}.{ext}'
    (output / name).write_bytes(data)
    emitted.append(name)
    return name


glb, textures, exterior_stats = exterior(source, analysis['rendering'])
packed = io.BytesIO()
with zipfile.ZipFile(packed, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.writestr(zipfile.ZipInfo('motion.glb'), motion_exterior(Path(sys.argv[6]), analysis['rendering']), compress_type=zipfile.ZIP_DEFLATED)
    entry = zipfile.ZipInfo('exterior.glb', (1980, 1, 1, 0, 0, 0))
    archive.writestr(entry, glb, compress_type=zipfile.ZIP_DEFLATED)
    for name, data in sorted(textures.items()):
        archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    if len(sys.argv) > 3:
        analysis = json.loads(Path(sys.argv[3]).read_text())
        assert analysis['schema'] == 1 and analysis['vehicleId'] == 'germ_leopard_2a4'
        archive.writestr(zipfile.ZipInfo('protection-data.json', (1980, 1, 1, 0, 0, 0)),
                        json.dumps(analysis, separators=(',', ':')).encode(), compress_type=zipfile.ZIP_DEFLATED)
    xray_source = Path(sys.argv[4])
    xray_name = analysis['rendering']['xrayModel']
    xray = json.loads((xray_source / (xray_name + '.gltf')).read_text())
    assert hashlib.sha256((xray_source / (xray_name + '.gltf')).read_bytes()).hexdigest() == analysis['rendering']['assetSources']['interior']['gltfSha256']
    tree = xray['nodes'][0]['extras']['vehicleNodes']
    registry = analysis['rendering']['xrayParts']
    primitives = xray['meshes'][0]['primitives']
    xray['nodes'] = [{'name': xray_name, 'children': []}]
    xray['meshes'] = []
    for primitive in primitives:
        name = tree[primitive['extras']['vehicleNode']]['name']
        if name not in registry:
            continue
        mesh_index = len(xray['meshes'])
        xray['meshes'].append({'name': name, 'primitives': [primitive]})
        xray['nodes'][0]['children'].append(len(xray['nodes']))
        xray['nodes'].append({'name': name, 'mesh': mesh_index, 'extras': {'protectionPart': registry[name]}})
    assert set(registry) == {m['name'] for m in xray['meshes']}
    assert xray['meshes'] and not xray.get('images')
    xray_binary = (xray_source / xray['buffers'][0].pop('uri')).read_bytes()
    assert hashlib.sha256(xray_binary).hexdigest() == analysis['rendering']['assetSources']['interior']['bufferSha256']
    xray_schema = json.dumps(xray, separators=(',', ':')).encode()
    xray_schema += b' ' * (-len(xray_schema) % 4)
    xray_binary += bytes(-len(xray_binary) % 4)
    xray_glb = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(xray_schema) + len(xray_binary), len(xray_schema), b'JSON') + xray_schema + struct.pack('<I4s', len(xray_binary), b'BIN\0') + xray_binary
    archive.writestr(zipfile.ZipInfo('interior.glb', (1980, 1, 1, 0, 0, 0)), xray_glb, compress_type=zipfile.ZIP_DEFLATED)
payload = packed.getvalue()
archive_name = asset('leopard-2a4', 'zip', payload)
manifest = {archive_name: {'size': len(payload), 'sha256': hashlib.sha256(payload).hexdigest(), 'label': analysis['display']['name'] + ' · 基础模型', 'contents': '外观 LOD 1、内饰 X-ray、防护与碰撞资料'}}
hd_glb, hd_textures, hd_stats = exterior(Path(sys.argv[5]), analysis['rendering'], high=True)
hd_packed = io.BytesIO()
with zipfile.ZipFile(hd_packed, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.writestr(zipfile.ZipInfo('exterior.glb', (1980,1,1,0,0,0)), hd_glb, compress_type=zipfile.ZIP_DEFLATED)
    for name, data in sorted(hd_textures.items()): archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
hd_bytes = hd_packed.getvalue()
assert len(hd_bytes)<25*1024*1024
hd_name = asset('leopard-2a4-hd','zip',hd_bytes)
manifest[hd_name] = {'size':len(hd_bytes),'sha256':hashlib.sha256(hd_bytes).hexdigest(), 'label': analysis['display']['name'] + ' · 高清外观', 'contents': '外观 LOD 0 与高清贴图'}
garage_settings = json.loads((here.parent.parent / 'data/protection-garage.json').read_text())
garage_glb = Path(sys.argv[7]).read_bytes()
assert len(garage_glb) == garage_settings['bytes']
assert hashlib.sha256(garage_glb).hexdigest() == garage_settings['sha256']
garage_packed = io.BytesIO()
with zipfile.ZipFile(garage_packed, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.writestr(zipfile.ZipInfo('garage.glb', (1980,1,1,0,0,0)), garage_glb, compress_type=zipfile.ZIP_DEFLATED)
garage_bytes = garage_packed.getvalue()
assert len(garage_bytes) < 25 * 1024 * 1024
garage_name = asset('garage', 'zip', garage_bytes)
manifest[garage_name] = {'size':len(garage_bytes),'sha256':hashlib.sha256(garage_bytes).hexdigest(), 'label': '原始车库 · 坦克展示区', 'contents': '车库模型与贴图'}

worker_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'analysis-worker.js'), '--bundle', '--minify', '--format=iife'])
worker_name = asset('analysis-worker', 'js', worker_bundle)
load_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'load-worker.js'), '--bundle', '--minify', '--format=iife'])
load_name = asset('load-worker', 'js', load_bundle)
bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'viewer.js'), '--bundle', '--minify', '--format=iife', '--legal-comments=inline', '--define:LOAD_WORKER_FILE=' + json.dumps('./' + load_name), '--define:ANALYSIS_WORKER_FILE=' + json.dumps('./' + worker_name), '--define:GARAGE_ARCHIVE=' + json.dumps(garage_name), '--define:HD_ARCHIVE=' + json.dumps(hd_name), '--define:MODEL_ARCHIVE=' + json.dumps(archive_name), '--define:MODEL_ASSETS=' + json.dumps(manifest, sort_keys=True)])
viewer = asset('viewer', 'js', bundle)
html = (here / 'index.html').read_text().replace('</style>', (here / 'game-panel.css').read_text() + '</style>')
if len(sys.argv) > 3:
    html = html.replace('豹 2A4', html_utils.escape(analysis['display']['name']))
    html = html.replace('推土铲已安装 · 炮塔朝前', html_utils.escape(analysis['display']['configuration']))
    html = html.replace('https://wiki.warthunder.com/unit/germ_leopard_2a4', html_utils.escape(analysis['display']['wikiUrl'], quote=True))
font = asset('font', 'ttf', (here.parent.parent / 'src/assets/FiraSansCondensed-Regular.ttf').read_bytes())
html = html.replace('<style>', '<style>@font-face{font-family:"Fira Sans Condensed";src:url("./' + font + '") format("truetype");font-display:swap}')
html = re.sub(r'<style>(.*?)</style>', lambda match: '<link rel="stylesheet" href="./' + asset('panel','css',match[1].encode()) + '">', html, flags=re.S)
html = re.sub(r'<script(?: id="logic")?>(.*?)</script>', lambda match: '<script defer src="./' + asset('panel','js',match[1].encode()) + '"></script>', html, flags=re.S)
(output / 'index.html').write_text(html.replace('</html>', f'<script defer src="./{viewer}"></script></html>'))
emitted.append('index.html')
report = {'schema': 1, 'git': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=here, text=True).strip(),
          'sourceDataSha256': hashlib.sha256(Path(sys.argv[3]).read_bytes()).hexdigest() if len(sys.argv) > 3 else None,
          'files': [
    {'name': name, 'bytes': (output / name).stat().st_size,
     'sha256': hashlib.sha256((output / name).read_bytes()).hexdigest()}
    for name in emitted
]}
(output.parent / (output.name + '-manifest.json')).write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps({'exterior': exterior_stats, 'hd': hd_stats, 'baseBytes':len(payload),'hdBytes':len(hd_bytes)}))
