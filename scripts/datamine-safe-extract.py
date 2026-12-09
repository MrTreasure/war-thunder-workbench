"""Verify GitHub tree evidence and stream selected files without tar.extract()."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tarfile
from datetime import datetime, timezone

REPOSITORY = 'gszabi99/War-Thunder-Datamine'
SUBTREES = ('aces.vromfs.bin_u', 'char.vromfs.bin_u', 'lang.vromfs.bin_u')
API = f'https://api.github.com/repos/{REPOSITORY}/git/trees/'
PARSER = 'sync-datamine-source-v1'


def now():
    return datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')


def safe_path(value):
    if not isinstance(value, str) or not value or len(value) > 4096:
        raise ValueError('Invalid path')
    if '\\' in value or any(ord(c) < 32 for c in value):
        raise ValueError(f'Unsafe path: {value!r}')
    if any(p in ('', '.', '..') for p in value.split('/')):
        raise ValueError(f'Unsafe path: {value!r}')
    return value


def sha(value):
    if not isinstance(value, str) or not re.fullmatch('[0-9a-f]{40}', value):
        raise ValueError('Expected full Git SHA1')
    return value


def load_json(path):
    return json.loads(path.read_bytes())


def write_json(path, value):
    with path.open('x', encoding='utf8') as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    path.chmod(0o644)


def tree_entries(data):
    if data.get('truncated') is not False:
        raise ValueError('Missing or truncated official tree')
    sha(data['sha'])
    entries = {}
    for item in data['tree']:
        path = safe_path(item['path'])
        if path in entries:
            raise ValueError(f'Duplicate tree path: {path}')
        sha(item['sha'])
        if (item['type'], item['mode']) not in (('tree', '040000'), ('blob', '100644'), ('blob', '100755')):
            raise ValueError(f'Links or unsupported tree entry: {path}')
        if item['type'] == 'blob' and (type(item.get('size')) is not int or item['size'] < 0):
            raise ValueError(f'Invalid blob size: {path}')
        entries[path] = item
    return entries


def evidence(tree_dir, commit):
    root = load_json(tree_dir / 'root.json')
    if root['sha'] != commit or root.get('url') != API + commit:
        raise ValueError('Root tree is not bound to requested commit')
    root_entries = tree_entries(root)
    expected = {'version': root_entries['version']}
    if expected['version']['type'] != 'blob':
        raise ValueError('version is not a blob')
    for subtree in SUBTREES:
        data = load_json(tree_dir / f'{subtree}.json')
        if root_entries[subtree]['type'] != 'tree' or data['sha'] != root_entries[subtree]['sha'] or data.get('url') != API + data['sha']:
            raise ValueError(f'Unbound subtree: {subtree}')
        entries = tree_entries(data)
        # Recompute every nested Git tree hash, detecting omitted or altered metadata.
        children = {'': []}
        for path, item in entries.items():
            parent, _, name = path.rpartition('/')
            if parent and (parent not in entries or entries[parent]['type'] != 'tree'):
                raise ValueError(f'Missing parent tree: {path}')
            children.setdefault(parent, []).append((name, item))
            if item['type'] == 'tree':
                children.setdefault(path, [])
            else:
                expected[f'{subtree}/{path}'] = item
        for path, values in children.items():
            values.sort(key=lambda pair: (pair[0] + ('/' if pair[1]['type'] == 'tree' else '')).encode('utf8'))
            payload = b''.join((item['mode'].lstrip('0') + ' ' + name).encode('utf8') + b'\0' + bytes.fromhex(item['sha']) for name, item in values)
            digest = hashlib.sha1(f'tree {len(payload)}\0'.encode() + payload).hexdigest()
            target = entries[path]['sha'] if path else data['sha']
            if digest != target:
                raise ValueError(f'Git tree SHA1 mismatch: {subtree}/{path}')
    return expected


def file_hash(path, size=None):
    actual_size = path.stat().st_size
    if size is not None and actual_size != size:
        raise ValueError(f'Byte count mismatch: {path}')
    git = hashlib.sha1(f'blob {actual_size}\0'.encode())
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            git.update(chunk)
            digest.update(chunk)
    return actual_size, git.hexdigest(), digest.hexdigest()


def extract(archive, stage, tree_dir, commit, archive_proof):
    expected = evidence(tree_dir, commit)
    prefix = f'War-Thunder-Datamine-{commit}'
    seen, files = set(), {}
    bytes_total = sum(item['size'] for item in expected.values())
    print(json.dumps({'phase': 'extracting', 'expectedFiles': len(expected), 'expectedBytes': bytes_total}), flush=True)
    # Explicit gzip streaming also verifies CRC/trailer and accepts .part filenames.
    with archive.open('rb') as raw, gzip.GzipFile(fileobj=raw) as compressed, tarfile.open(fileobj=compressed, mode='r|') as tar:
        for member in tar:
            name = member.name.rstrip('/') if member.isdir() else member.name
            safe_path(name)
            if not (name == prefix or name.startswith(prefix + '/')):
                raise ValueError(f'Unexpected archive root: {name}')
            if not member.isdir() and not member.isreg():
                raise ValueError(f'Archive contains link or special file: {name}')
            path = name[len(prefix) + 1:]
            selected = path == 'version' or any(path == sub or path.startswith(sub + '/') for sub in SUBTREES)
            if not selected or member.isdir():
                continue
            if path in seen or path not in expected:
                raise ValueError(f'Duplicate or unlisted selected file: {path}')
            seen.add(path)
            item = expected[path]
            if member.size != item['size']:
                raise ValueError(f'Archive size mismatch: {path}')
            destination = stage / path
            destination.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
            git = hashlib.sha1(f'blob {member.size}\0'.encode())
            digest = hashlib.sha256()
            received = 0
            with tar.extractfile(member) as source, destination.open('xb') as target:
                for chunk in iter(lambda: source.read(1024 * 1024), b''):
                    received += len(chunk)
                    git.update(chunk)
                    digest.update(chunk)
                    target.write(chunk)
            destination.chmod(0o644)
            if received != member.size or git.hexdigest() != item['sha']:
                raise ValueError(f'Git blob SHA1 mismatch: {path}')
            checked_at = now()
            proof = {'repository': REPOSITORY, 'commit': commit, 'path': path,
                     'url': f'https://raw.githubusercontent.com/{REPOSITORY}/{commit}/{path}',
                     'checkedAt': checked_at, 'bytes': received, 'sha256': digest.hexdigest(),
                     'gitBlobSha1': git.hexdigest(), 'sourceKind': 'datamine', 'parserVersion': PARSER}
            write_json(Path(str(destination) + '.source.json'), proof)
            files[path] = {'bytes': received, 'sha256': proof['sha256'], 'gitBlobSha1': proof['gitBlobSha1'], 'checkedAt': checked_at}
            if len(files) % 5000 == 0:
                print(json.dumps({'phase': 'extracting', 'verifiedFiles': len(files)}), flush=True)
        # tar stops at its zero block; drain gzip to verify the complete compressed stream.
        for _ in iter(lambda: compressed.read(1024 * 1024), b''):
            pass
    missing = sorted(set(expected) - seen)
    if missing:
        raise ValueError(f'Missing {len(missing)} selected blobs: {missing[:5]}')
    game_version = (stage / 'version').read_text().strip()
    if not re.fullmatch(r'\d+\.\d+\.\d+\.\d+', game_version):
        raise ValueError('Invalid game version')
    metadata = stage / 'metadata'
    metadata.mkdir(mode=0o755)
    proofs = {}
    for name in ('root',) + SUBTREES:
        original = tree_dir / f'{name}.json'
        body = original.read_bytes()
        (metadata / f'{name}.json').write_bytes(body)
        (metadata / f'{name}.json').chmod(0o644)
        proofs[f'metadata/{name}.json'] = {'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest(), 'gitTreeSha1': load_json(original)['sha']}
    manifest = {'schemaVersion': 1, 'state': 'ready', 'repository': REPOSITORY, 'commit': commit,
                'gameVersion': game_version, 'checkedAt': now(), 'parserVersion': PARSER,
                'scope': list(SUBTREES) + ['version'], 'fileCount': len(files), 'bytes': bytes_total,
                'archive': archive_proof, 'metadata': proofs, 'files': dict(sorted(files.items()))}
    write_json(stage / 'manifest.json', manifest)
    print(json.dumps({'phase': 'verified', 'fileCount': len(files), 'bytes': bytes_total, 'gameVersion': game_version}), flush=True)


def verify_ready(snapshot, commit):
    # Fast reuse: check complete metadata proofs + official inventory and critical source bodies.
    # Full initial verification is recorded immutably; no archive scan on reuse.
    if snapshot.is_symlink():
        raise ValueError('Snapshot must not be a symlink')
    manifest = load_json(snapshot / 'manifest.json')
    if manifest.get('schemaVersion') != 1 or manifest.get('state') != 'ready' or manifest['commit'] != commit or manifest['repository'] != REPOSITORY:
        raise ValueError('Invalid ready snapshot')
    for path, proof in manifest['metadata'].items():
        safe_path(path)
        body = (snapshot / path).read_bytes()
        if len(body) != proof['bytes'] or hashlib.sha256(body).hexdigest() != proof['sha256']:
            raise ValueError('Metadata proof mismatch')
    expected = evidence(snapshot / 'metadata', commit)
    if set(manifest['files']) != set(expected) or manifest['fileCount'] != len(expected):
        raise ValueError('Snapshot inventory mismatch')
    for path, item in expected.items():
        proof = manifest['files'][path]
        if proof['bytes'] != item['size'] or proof['gitBlobSha1'] != item['sha']:
            raise ValueError(f'Inventory proof mismatch: {path}')
    critical = ['version', 'char.vromfs.bin_u/config/wpcost.blkx', 'char.vromfs.bin_u/config/shop.blkx',
                'char.vromfs.bin_u/config/rank.blkx', 'char.vromfs.bin_u/config/unittags.blkx',
                'lang.vromfs.bin_u/lang/units.csv', 'lang.vromfs.bin_u/lang/units_weaponry.csv',
                'lang.vromfs.bin_u/lang/units_modifications.csv']
    for path in critical:
        if path not in expected:
            if path == 'version':
                raise ValueError('Missing version')
            continue
        target = snapshot / path
        if any(p.is_symlink() for p in [target, *target.parents] if p != snapshot.parent):
            raise ValueError('Critical path is a symlink')
        size, git, digest = file_hash(target)
        proof = manifest['files'][path]
        sidecar = load_json(Path(str(target) + '.source.json'))
        if (size, git, digest) != (proof['bytes'], proof['gitBlobSha1'], proof['sha256']):
            raise ValueError(f'Critical source mismatch: {path}')
        for key, value in {'repository': REPOSITORY, 'commit': commit, 'path': path, 'bytes': size, 'sha256': digest,
                           'url': f'https://raw.githubusercontent.com/{REPOSITORY}/{commit}/{path}'}.items():
            if sidecar.get(key) != value:
                raise ValueError(f'Critical sidecar mismatch: {path}')
    if (snapshot / 'version').read_text().strip() != manifest['gameVersion']:
        raise ValueError('Snapshot game version mismatch')
    print(json.dumps({'phase': 'reused-ready', 'fileCount': manifest['fileCount'], 'gameVersion': manifest['gameVersion']}), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--commit', required=True)
    parser.add_argument('--archive', type=Path)
    parser.add_argument('--stage', type=Path)
    parser.add_argument('--tree-dir', type=Path)
    parser.add_argument('--archive-proof', type=Path)
    parser.add_argument('--verify', type=Path)
    args = parser.parse_args()
    sha(args.commit)
    if args.verify:
        verify_ready(args.verify, args.commit)
    else:
        extract(args.archive, args.stage, args.tree_dir, args.commit, load_json(args.archive_proof))
