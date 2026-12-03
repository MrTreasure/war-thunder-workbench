import hashlib
import json
import re
import struct
import subprocess
import sys
import tarfile
from pathlib import Path


def prepare(archive, catalog, target):
    maps = {item['id'] for item in json.loads(catalog.read_text())['maps']}
    target.mkdir(mode=0o755, parents=True, exist_ok=False)
    metadata = {}
    unmatched = []
    seen = set()
    with subprocess.Popen(['zstd', '-dc', '--', archive], stdout=subprocess.PIPE) as decoder:
        with tarfile.open(fileobj=decoder.stdout, mode='r|') as contents:
            for entry in contents:
                name = re.fullmatch(r'([A-Za-z0-9_-]{1,100})\.bin\.png', entry.name)
                if not name or not entry.isfile() or entry.size > 8 * 1024 * 1024:
                    raise ValueError(f'Unexpected heatmap archive entry: {entry.name}')
                map_id = name[1]
                if map_id in seen:
                    raise ValueError(f'Duplicate heatmap: {map_id}')
                seen.add(map_id)
                with contents.extractfile(entry) as image:
                    png = image.read()
                if png[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' or len(png) < 33:
                    raise ValueError(f'Invalid PNG: {entry.name}')
                width, height, depth, color_type = struct.unpack('>IIBB', png[16:26])
                if not width or not height or color_type != 6 or depth not in (8, 16):
                    raise ValueError(f'Expected RGBA PNG: {entry.name}')
                if map_id not in maps:
                    unmatched.append(entry.name)
                    continue
                destination = target / f'{map_id}.png'
                destination.write_bytes(png)
                destination.chmod(0o644)
                metadata[map_id] = {
                    'source': entry.name,
                    'bytes': len(png),
                    'sha256': hashlib.sha256(png).hexdigest(),
                    'width': width,
                    'height': height,
                }
        decoder.stdout.read()
        if decoder.wait():
            raise RuntimeError('The heatmap archive could not be decompressed')
    return {'maps': metadata, 'unmatched': unmatched}


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit('Usage: prepare-map-heatmaps.py <archive.tar.zst> <ground-maps.json> <new-private-dir>')
    print(json.dumps(prepare(*map(Path, sys.argv[1:]))))
