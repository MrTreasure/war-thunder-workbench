import concurrent.futures, hashlib, json, struct, subprocess
from pathlib import Path

def glb(document, binary):
    schema=json.dumps(document,separators=(',',':')).encode();schema+=b' '*(-len(schema)%4);binary+=bytes(-len(binary)%4)
    return struct.pack('<4sIII4s',b'glTF',2,28+len(schema)+len(binary),len(schema),b'JSON')+schema+struct.pack('<I4s',len(binary),b'BIN\0')+binary

def exterior(source, settings, high=False):
    source=Path(source);model=json.loads((source/'leopard_2a4.gltf').read_text());proof=settings['assetSources']['hdExterior' if high else 'exterior']
    assert hashlib.sha256((source/'leopard_2a4.gltf').read_bytes()).hexdigest()==proof['gltfSha256']
    binary=(source/model['buffers'][0].pop('uri')).read_bytes();assert hashlib.sha256(binary).hexdigest()==proof['bufferSha256']
    tree=model['nodes'][0]['extras']['vehicleNodes'];hidden=set(settings['hiddenNodes'])
    def visible(index):
        seen=set()
        while index is not None:
            assert index not in seen;seen.add(index)
            if tree[index]['name'] in hidden:return False
            index=tree[index]['parent']
        return True
    primitives=[p for p in model['meshes'][0]['primitives'] if visible(p['extras']['vehicleNode'])]
    model['meshes'][0]['primitives']=primitives
    used=sorted({p['material'] for p in primitives});mapping={old:new for new,old in enumerate(used)}
    model['materials']=[model['materials'][i] for i in used]
    for p in primitives:p['material']=mapping[p['material']]
    def texture_refs(value):
        if isinstance(value,dict):
            for key,item in value.items():
                if key.endswith('Texture') and isinstance(item,dict) and 'index' in item:yield item
                else:yield from texture_refs(item)
        elif isinstance(value,list):
            for item in value:yield from texture_refs(item)
    refs=list(texture_refs(model['materials']));used=sorted({r['index'] for r in refs});mapping={old:new for new,old in enumerate(used)}
    model['textures']=[model['textures'][i] for i in used]
    for ref in refs:ref['index']=mapping[ref['index']]
    used=sorted({t['source'] for t in model['textures']});mapping={old:new for new,old in enumerate(used)}
    model['images']=[model['images'][i] for i in used]
    for t in model['textures']:t['source']=mapping[t['source']]
    limit=settings['hdTextureMaxEdge' if high else 'textureMaxEdge']
    def convert(image):
        filename=image['uri'];assert Path(filename).name==filename
        quality=(96 if '_normal' in filename else 92) if high else (86 if '_normal' in filename else 80)
        while True:
            data=subprocess.check_output(['ffmpeg','-v','error','-threads','1','-i',str(source/filename),'-vf',f"scale=w='min({limit},iw)':h='min({limit},ih)':force_original_aspect_ratio=decrease",'-filter_threads','1','-c:v','libwebp','-compression_level','6','-quality',str(quality),'-threads','1','-f','webp','pipe:1'])
            if len(data)<=2000000:break
            quality-=6
            assert quality>=40,'Texture exceeds publication limit'
        image.update(uri='surface.'+hashlib.sha256(data).hexdigest()[:16]+'.webp',mimeType='image/webp')
        return image['uri'],data
    with concurrent.futures.ThreadPoolExecutor(3) as pool:textures=dict(pool.map(convert,model['images']))
    for t in model['textures']:t.setdefault('extensions',{})['EXT_texture_webp']={'source':t.pop('source')}
    for key in ['extensionsUsed','extensionsRequired']:model.setdefault(key,[]).append('EXT_texture_webp')
    stats={'primitives':len(primitives),'materials':len(model['materials']),'textures':len(textures),'triangles':sum(model['accessors'][p['indices']]['count']//3 for p in primitives),'lod':settings['hdExteriorLod' if high else 'exteriorLod'],'textureMaxEdge':limit}
    return glb(model,binary),textures,stats


def motion_exterior(source, settings):
    source = Path(source)
    raw = (source/'leopard_2a4.gltf').read_bytes()
    proof = settings['assetSources']['motionExterior']
    assert hashlib.sha256(raw).hexdigest() == proof['gltfSha256']
    model = json.loads(raw)
    binary = (source/model['buffers'][0].pop('uri')).read_bytes()
    assert hashlib.sha256(binary).hexdigest() == proof['bufferSha256']
    tree = model['nodes'][0]['extras']['vehicleNodes']
    hidden = set(settings['hiddenNodes'])
    def visible(index):
        seen = set()
        while index is not None:
            assert index not in seen
            seen.add(index)
            if tree[index]['name'] in hidden: return False
            index = tree[index]['parent']
        return True
    primitives = [p for p in model['meshes'][0]['primitives'] if visible(p['extras']['vehicleNode'])]
    model['meshes'][0]['primitives'] = primitives
    # Names bind to already-loaded exterior materials at runtime. No additional
    # texture download/decoding, and both quality modes share the same motion LOD.
    model['materials'] = [{'name': m['name']} for m in model['materials']]
    for key in ['images', 'textures', 'samplers']: model.pop(key, None)
    assert len({m['name'] for m in model['materials']}) == len(model['materials'])
    return glb(model, binary)
