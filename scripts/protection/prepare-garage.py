"""Crop the original exported garage. Repack existing geometry/textures, never synthesize assets."""
import argparse, copy, hashlib, io, json, math, struct
from pathlib import Path
from PIL import Image

places = {
    'tank': ([13.899999618530273, 45, -640.2999877929688], -102, 'protection-garage-regular.json'),
    'tank_premium': ([-56.84109878540039, 46.65599822998047, -712.030029296875], 45, 'protection-garage.json'),
}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('destination', type=Path)
parser.add_argument('--place', choices=places, default='tank_premium')
args = parser.parse_args()
raw = args.source.read_bytes()
size = struct.unpack_from('<I', raw, 12)[0]
doc = json.loads(raw[20:20 + size])
binary = raw[28 + size:]
# config/hangar.blk unitPos, original Dagor axes.
anchor, rotation, config = places[args.place]
radius = 45
out = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
       'nodes': [copy.deepcopy(doc['nodes'][0])], 'meshes': [], 'materials': [], 'textures': [],
       'images': [], 'accessors': [], 'bufferViews': [], 'buffers': [],
       'extensionsUsed': ['EXT_mesh_gpu_instancing'], 'extensionsRequired': ['EXT_mesh_gpu_instancing']}
blob = bytearray()
maps = {key: {} for key in ['accessors', 'meshes', 'materials', 'textures', 'images', 'bufferViews']}

def view(data):
    blob.extend(bytes(-len(blob) % 4))
    index = len(out['bufferViews'])
    out['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
    blob.extend(data)
    return index

def view_bytes(index):
    v = doc['bufferViews'][index]
    return binary[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]

def values(index):
    a = doc['accessors'][index]
    assert a['componentType'] == 5126 and a['type'] in ['VEC3', 'VEC4']
    count = int(a['type'][-1])
    b = view_bytes(a['bufferView'])
    start = a.get('byteOffset', 0)
    return list(struct.iter_unpack('<' + 'f' * count, b[start:start + count * a['count'] * 4]))

def copy_item(kind, index):
    if index in maps[kind]:
        return maps[kind][index]
    item = copy.deepcopy(doc[kind][index])
    if kind == 'bufferViews':
        return view(view_bytes(index))
    if kind == 'accessors':
        item['bufferView'] = copy_item('bufferViews', item['bufferView'])
    elif kind == 'images':
        image = Image.open(io.BytesIO(view_bytes(item['bufferView'])))
        image.thumbnail((512, 512))
        encoded = io.BytesIO()
        image.save(encoded, format='WEBP', quality=82, method=4)
        item = {'bufferView': view(encoded.getvalue()), 'mimeType': 'image/webp'}
    elif kind == 'textures':
        item['source'] = copy_item('images', item['source'])
        item.pop('sampler', None)
    elif kind == 'materials':
        texture = item.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if texture:
            texture['index'] = copy_item('textures', texture['index'])
    elif kind == 'meshes':
        for p in item['primitives']:
            p['attributes'] = {key: copy_item('accessors', a) for key, a in p['attributes'].items()}
            p['indices'] = copy_item('accessors', p['indices'])
            p['material'] = copy_item('materials', p['material'])
    target = len(out[kind])
    maps[kind][index] = target
    out[kind].append(item)
    return target

placements = 0
for node in doc['nodes'][1:]:
    if any(term in node['name'] for term in ['debris', 'ground_plant', 'wooden_stick', 'grass', 'dandelion']):
        continue
    attributes = node.get('extensions', {}).get('EXT_mesh_gpu_instancing', {}).get('attributes')
    points = values(attributes['TRANSLATION']) if attributes else [node.get('translation', [0, 0, 0])]
    kept = [i for i, p in enumerate(points) if math.hypot(p[0] - anchor[2], p[2] - anchor[0]) <= radius]
    if not kept:
        continue
    n = copy.deepcopy(node)
    n['mesh'] = copy_item('meshes', node['mesh'])
    if attributes:
        for key, index in attributes.items():
            original = values(index)
            a = { 'bufferView': view(b''.join(struct.pack('<' + 'f' * len(original[i]), *original[i]) for i in kept)),
                  'componentType': 5126, 'count': len(kept), 'type': doc['accessors'][index]['type'] }
            n['extensions']['EXT_mesh_gpu_instancing']['attributes'][key] = len(out['accessors'])
            out['accessors'].append(a)
    out['nodes'].append(n)
    placements += len(kept)
out['nodes'][0]['children'] = list(range(1, len(out['nodes'])))
out['nodes'][0]['name'] = 'original-tank-garage'
for texture in out['textures']:
    texture['extensions'] = {'EXT_texture_webp': {'source': texture.pop('source')}}
out['extensionsUsed'].append('EXT_texture_webp')
out['extensionsRequired'].append('EXT_texture_webp')
blob.extend(bytes(-len(blob) % 4))
out['buffers'] = [{'byteLength': len(blob)}]
header = json.dumps(out, separators=(',', ':')).encode()
header += b' ' * (-len(header) % 4)
glb = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(header) + len(blob), len(header), b'JSON') + header + struct.pack('<I4s', len(blob), b'BIN\0') + blob
args.destination.write_bytes(glb)
triangles = sum(out['accessors'][p['indices']]['count'] // 3 for m in out['meshes'] for p in m['primitives'])
report = {'schema': 1, 'level': 'hangar_field_premium', 'place': args.place, 'anchor': anchor,
          'rotationDegrees': rotation, 'radiusMetres': radius, 'textureMaxEdge': 512,
          'placements': placements, 'meshes': len(out['meshes']), 'materials': len(out['materials']),
          'primitives': sum(len(m['primitives']) for m in out['meshes']), 'uniqueTriangles': triangles,
          'bytes': len(glb), 'sha256': hashlib.sha256(glb).hexdigest(),
          'sourceGlbSha256': hashlib.sha256(raw).hexdigest(),
          'basis': 'original-local-client-garage-crop',
          'limitations': ['Cropped original garage geometry; decorative debris and small plants omitted.',
                          'Original diffuse textures resized and WebP encoded. Native lighting, atmosphere and material shaders are not reproduced.']}
(Path(__file__).resolve().parents[2] / 'data' / config).write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report))
