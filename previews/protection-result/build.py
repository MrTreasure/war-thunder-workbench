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
model = json.loads((source / 'leopard_2a4.gltf').read_text())
assert model['nodes'][0]['name'] == 'leopard_2a4'
assert hashlib.sha256((source / 'leopard_2a4.gltf').read_bytes()).hexdigest() == analysis['rendering']['assetSources']['exterior']['gltfSha256']
emitted = []


def asset(prefix, ext, data):
    name = f'{prefix}.{hashlib.sha256(data).hexdigest()[:16]}.{ext}'
    (output / name).write_bytes(data)
    emitted.append(name)
    return name


def convert(image):
    filename = image['uri']
    assert Path(filename).name == filename and filename.endswith('.png')
    quality = '86' if '_normal' in filename else '80'
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-threads', '1', '-i', str(source / filename), '-vf', "scale=w='min(1024,iw)':h='min(1024,ih)':force_original_aspect_ratio=decrease", '-filter_threads', '1', '-c:v', 'libwebp', '-compression_level', '6', '-quality', quality, '-threads', '1', '-f', 'webp', 'pipe:1'])
    assert data[:4] == b'RIFF' and data[8:12] == b'WEBP'
    image.update(uri='surface.' + hashlib.sha256(data).hexdigest()[:16] + '.webp', mimeType='image/webp')
    return image['uri'], data


with concurrent.futures.ThreadPoolExecutor(3) as pool:
    textures = dict(pool.map(convert, model['images']))
for texture in model['textures']:
    texture.setdefault('extensions', {})['EXT_texture_webp'] = {'source': texture.pop('source')}
for key in ('extensionsUsed', 'extensionsRequired'):
    model.setdefault(key, []).append('EXT_texture_webp')
buffer, = model['buffers']
binary = (source / buffer.pop('uri')).read_bytes()
assert len(binary) == buffer['byteLength']
assert hashlib.sha256(binary).hexdigest() == analysis['rendering']['assetSources']['exterior']['bufferSha256']
for primitive in model['meshes'][0]['primitives']:
    assert 'TEXCOORD_0' in primitive['attributes']
    assert 0 <= primitive['material'] < len(model['materials'])
schema = json.dumps(model, separators=(',', ':')).encode()
schema += b' ' * (-len(schema) % 4)
binary += bytes(-len(binary) % 4)
glb = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(schema) + len(binary), len(schema), b'JSON') + schema + struct.pack('<I4s', len(binary), b'BIN\0') + binary
packed = io.BytesIO()
with zipfile.ZipFile(packed, 'w', zipfile.ZIP_DEFLATED) as archive:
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
manifest = {archive_name: {'size': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}}
worker_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'analysis-worker.js'), '--bundle', '--minify', '--format=iife'])
worker_name = asset('analysis-worker', 'js', worker_bundle)
load_bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'load-worker.js'), '--bundle', '--minify', '--format=iife'])
load_name = asset('load-worker', 'js', load_bundle)
bundle = subprocess.check_output([os.environ['ESBUILD'], str(here / 'viewer.js'), '--bundle', '--minify', '--format=iife', '--legal-comments=inline', '--define:LOAD_WORKER_FILE=' + json.dumps('./' + load_name), '--define:ANALYSIS_WORKER_FILE=' + json.dumps('./' + worker_name), '--define:MODEL_ARCHIVE=' + json.dumps(archive_name), '--define:MODEL_ASSETS=' + json.dumps(manifest, sort_keys=True)])
viewer = asset('viewer', 'js', bundle)
html = (here / 'index.html').read_text()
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
print(f"{len(model['meshes'][0]['primitives'])} primitives, {len(model['materials'])} materials, {len(model['images'])} textures; geometry {len(packed.getvalue()):,} bytes")
