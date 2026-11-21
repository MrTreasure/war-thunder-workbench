"""Crop the original exported garage. Repack existing geometry/textures, never synthesize assets."""
import argparse, copy, functools, hashlib, io, json, math, re, struct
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
parser.add_argument('--foliage', type=Path, required=True, help='opacity textures from export-garage-foliage.rs')
parser.add_argument('--terrain', type=Path, help='wt-unpack level --gltf output, for the shared surroundings')
parser.add_argument('--ground-colour', type=Path, help='original land-class bake from export-garage-ground.rs')
args = parser.parse_args()
landscape = args.terrain is not None
if landscape != (args.ground_colour is not None):
    parser.error('--terrain and --ground-colour must be supplied together')
raw = args.source.read_bytes()
size = struct.unpack_from('<I', raw, 12)[0]
doc = json.loads(raw[20:20 + size])
binary = raw[28 + size:]
foliage_index = json.loads((args.foliage / 'index.json').read_text())
foliage_used = {}
# config/hangar.blk unitPos, original Dagor axes.
anchor, rotation, config = places[args.place]
radius = 45
texture_edge = 256 if landscape else 512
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

def read_image(index):
    return Image.open(io.BytesIO(view_bytes(doc['images'][index]['bufferView']))).convert('RGBA')


@functools.lru_cache(maxsize=None)
def foliage_mask(index):
    image = read_image(index)
    key = hashlib.md5(struct.pack('<II', *image.size) + image.tobytes()).hexdigest()
    return foliage_index.get(key)


def merged_foliage(image, entry):
    mask_path = args.foliage / entry['file']
    data = mask_path.read_bytes()
    mask = Image.open(io.BytesIO(data)).convert('L')
    if mask.size != image.size:
        mask = mask.resize(image.size, Image.Resampling.LANCZOS)
    image.putalpha(mask)
    foliage_used[entry['mask']] = hashlib.sha256(data).hexdigest()
    return image


def copy_item(kind, index):
    if index in maps[kind]:
        return maps[kind][index]
    item = copy.deepcopy(doc[kind][index])
    if kind == 'bufferViews':
        return view(view_bytes(index))
    if kind == 'accessors':
        item['bufferView'] = copy_item('bufferViews', item['bufferView'])
    elif kind == 'images':
        image = read_image(index)
        mask = foliage_mask(index)
        if mask:
            image = merged_foliage(image, mask)
        image.thumbnail((texture_edge, texture_edge), Image.Resampling.LANCZOS if mask else Image.Resampling.BICUBIC)
        encoded = io.BytesIO()
        image.save(encoded, format='WEBP', quality=87 if mask else 82, method=4, exact=bool(mask))
        item = {'bufferView': view(encoded.getvalue()), 'mimeType': 'image/webp'}
    elif kind == 'textures':
        item['source'] = copy_item('images', item['source'])
        item.pop('sampler', None)
    elif kind == 'materials':
        texture = item.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if texture:
            masked = foliage_mask(doc['textures'][texture['index']]['source'])
            if masked:
                item.update(alphaMode='MASK', alphaCutoff=item.get('alphaCutoff', 0.5), doubleSided=True)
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

def load_terrain():
    terrain = json.loads(args.terrain.read_text())
    terrain_buffer = (args.terrain.parent / terrain['buffers'][0]['uri']).read_bytes()
    position = terrain['meshes'][0]['primitives'][0]['attributes']['POSITION']
    accessor = terrain['accessors'][position]
    offset = terrain['bufferViews'][accessor['bufferView']].get('byteOffset', 0) + accessor.get('byteOffset', 0)
    # wt-unpack reflects Dagor Z; HM2 is a row-major 1024² grid with 2 m sampling.
    assert accessor['count'] == 1024 ** 2 and accessor['min'][0] == -1024 and accessor['max'][2] == 1024
    def height(x, z):
        index = ((z + 1024) // 2) * 1024 + (x + 1024) // 2
        px, y, pz = struct.unpack_from('<fff', terrain_buffer, offset + index * 12)
        assert (px, pz) == (x, -z) and math.isfinite(y)
        return y
    return height, hashlib.sha256(terrain_buffer).hexdigest()


def add_terrain(height):
    def buffer(values, code, kind, component, bounds=False):
        a = {'bufferView': view(b''.join(struct.pack('<' + code, *v) for v in values)),
             'componentType': component, 'count': len(values), 'type': kind}
        if bounds:
            a.update(min=[min(col) for col in zip(*values)], max=[max(col) for col in zip(*values)])
        out['accessors'].append(a)
        return len(out['accessors']) - 1
    def coords(start, stop, a, b):
        # 2 m at the stands, 4 m elsewhere; preserve terrain around the concrete apron.
        return sorted(set(range(start, stop + 1, 4)) | set(range(a, b + 1, 2)))
    xs, zs = coords(-416, 368, -76, 36), coords(-1024, -288, -736, -620)
    positions, normals, uvs = [], [], []
    for j, z in enumerate(zs):
        for i, x in enumerate(xs):
            y = height(x, z)
            x0, x1 = xs[max(0, i - 1)], xs[min(i + 1, len(xs) - 1)]
            z0, z1 = zs[max(0, j - 1)], zs[min(j + 1, len(zs) - 1)]
            dx = (height(x1, z) - height(x0, z)) / (x1 - x0)
            dz = (height(x, z1) - height(x, z0)) / (z1 - z0)
            length = math.sqrt(dx * dx + dz * dz + 1)
            positions.append((x, y, -z))
            normals.append((-dx / length, 1 / length, dz / length))
            uvs.append(((x + 416) / 784, (z + 1024) / 736))
    indices = []
    for j in range(len(zs) - 1):
        for i in range(len(xs) - 1):
            a = j * len(xs) + i
            b = a + len(xs)
            indices.extend((n,) for n in (a, a + 1, b, a + 1, b + 1, b))
    texture = Image.open(args.ground_colour).convert('RGB')
    assert texture.size == (1568, 1472)
    encoded = io.BytesIO()
    texture.save(encoded, format='WEBP', quality=85, method=6)
    out['images'].append({'bufferView': view(encoded.getvalue()), 'mimeType': 'image/webp'})
    out['textures'].append({'source': len(out['images']) - 1})
    out['materials'].append({'name': 'original-terrain-surface', 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': len(out['textures']) - 1}, 'roughnessFactor': 1, 'metallicFactor': 0}})
    out['meshes'].append({'primitives': [{'attributes': {
        'POSITION': buffer(positions, 'fff', 'VEC3', 5126, True),
        'NORMAL': buffer(normals, 'fff', 'VEC3', 5126), 'TEXCOORD_0': buffer(uvs, 'ff', 'VEC2', 5126)},
        'indices': buffer(indices, 'H', 'SCALAR', 5123), 'material': len(out['materials']) - 1}]})
    out['scenes'][0]['nodes'].append(len(out['nodes']))
    out['nodes'].append({'name': 'original-terrain', 'mesh': len(out['meshes']) - 1})
    return len(indices) // 3


@functools.lru_cache(maxsize=None)
def has_cutout(texture_id):
    image_id = doc['textures'][texture_id]['source']
    if foliage_mask(image_id):
        return True
    alpha = read_image(image_id).getchannel('A').histogram()
    return min(sum(alpha[:127]), sum(alpha[127:])) >= sum(alpha) * 0.08


def scenery_selection(height):
    silhouettes = re.compile(r'^(?:tree_|hangar_(?:arch|field_(?:village_building|building|tower_[bcd]$|fence_a$|lighthouse|searchlight))|power_pole)')
    candidates = []
    for node_id, node in enumerate(doc['nodes'][1:], 1):
        if not silhouettes.search(node['name']):
            continue
        attributes = node.get('extensions', {}).get('EXT_mesh_gpu_instancing', {}).get('attributes')
        points = values(attributes['TRANSLATION']) if attributes else [node.get('translation', [0, 0, 0])]
        mesh = doc['meshes'][node['mesh']]
        tree = node['name'].startswith('tree_')
        if tree:
            materials = [doc['materials'][p['material']] for p in mesh['primitives']]
            # Include only trees with a verified embedded or original t1 cutout.
            if not any(material.get('alphaMode') == 'MASK' and
                       (texture := material.get('pbrMetallicRoughness', {}).get('baseColorTexture')) and has_cutout(texture['index'])
                       for material in materials):
                continue
        triangles = sum(doc['accessors'][p['indices']]['count'] // 3 for p in mesh['primitives'])
        for i, p in enumerate(points):
            distance = min(math.hypot(p[0] - a[2], p[2] - a[0]) for a, _, _ in places.values())
            if 45 < distance <= 300:
                base_y = height(round(p[2] / 2) * 2, round(p[0] / 2) * 2)
                # Some assets sit on cliff meshes absent from the simplified
                # scene. Leave them out rather than letting them hang in midair.
                if p[1] <= base_y + 2.5:
                    candidates.append((distance, node_id, i, p, triangles, tree))
    selection, slots, models = {}, set(), set()
    triangles = batches = 0
    for distance, node_id, i, p, count, tree in sorted(candidates):
        spacing = 13 if distance < 140 else 24
        slot = (spacing, int(p[2] // spacing), int(p[0] // spacing))
        if tree and slot in slots:
            continue
        primitives = len(doc['meshes'][doc['nodes'][node_id]['mesh']]['primitives'])
        if (node_id not in models and batches + primitives > 64) or triangles + count > 150000:
            continue
        selection.setdefault(node_id, []).append(i)
        if node_id not in models:
            batches += primitives
            models.add(node_id)
        if tree:
            slots.add(slot)
        triangles += count
    return selection, triangles

if landscape:
    terrain_height, terrain_sha256 = load_terrain()
    selection, scenery_triangles = scenery_selection(terrain_height)
else:
    selection, scenery_triangles = {}, 0
placements = 0
for node_id, node in enumerate(doc['nodes'][1:], 1):
    if any(term in node['name'] for term in ['debris', 'ground_plant', 'wooden_stick', 'grass', 'dandelion']):
        continue
    attributes = node.get('extensions', {}).get('EXT_mesh_gpu_instancing', {}).get('attributes')
    points = values(attributes['TRANSLATION']) if attributes else [node.get('translation', [0, 0, 0])]
    kept = selection.get(node_id, []) if landscape else [i for i, p in enumerate(points) if math.hypot(p[0] - anchor[2], p[2] - anchor[0]) <= radius]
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
out['nodes'][0]['name'] = 'original-distant-scenery' if landscape else 'original-tank-garage'
if landscape:
    terrain_triangles = add_terrain(terrain_height)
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
                          'Original diffuse and foliage cutout textures combined and WebP encoded. Native lighting, atmosphere and material shaders are not reproduced.']}
if landscape:
    config = 'protection-garage-environment.json'
    report = {'schema': 1, 'level': report['level'], 'basis': 'original-HM2-and-landclasses-with-sampled-native-placements',
              'platform': 'PC', 'boundsDagorXZ': [-416, -1024, 368, -288], 'placements': placements,
              'objectTriangles': scenery_triangles, 'terrainTriangles': terrain_triangles, 'primitives': report['primitives'],
              'bytes': report['bytes'], 'sha256': report['sha256'], 'sourceGlbSha256': report['sourceGlbSha256'],
              'terrainBufferSha256': terrain_sha256, 'groundColourSha256': hashlib.sha256(args.ground_colour.read_bytes()).hexdigest(),
              'skyPreset': 'clear', 'skySource': 'config/hangar.blk and gamedata/environments/weather_types_hangar_field.blk',
              'limitations': ['Original terrain simplified to a regular 2–4 m grid; land-class blend and available detail textures baked to WebP.',
                              'Distant objects sampled from native placements using original foliage masks when available; incompatible cliff meshes omitted.']}
assert foliage_used, 'no original foliage opacity masks used in this crop'
report['foliageMasks'] = foliage_used
(Path(__file__).resolve().parents[2] / 'data' / config).write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report))
