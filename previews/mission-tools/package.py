"""Deterministic, content-addressed mission packaging; standard library only.

Import is side-effect free. Call main(defaults, render_context) from a subject
wrapper, or supply the required CLI paths. --stage prepares NAS publish input;
it never publishes HTML or calls a deployment tool.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
import zipfile

HOST_PREFIX = 'https://render.mrtreasure.cc/war-thunder-trees/'
STAGE_ROOT = Path('/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees')
NAME = r'[a-zA-Z0-9][a-zA-Z0-9_-]*'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def atomic_write(path, body, immutable=False):
    require(not path.is_symlink(), f'Symlink output: {path}')
    if immutable and path.exists():
        require(path.is_file() and path.read_bytes() == body, f'Immutable resource collision: {path.name}')
        path.chmod(0o644)
        return
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '.', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
            os.fchmod(stream.fileno(), 0o644)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def json_write(path, value):
    atomic_write(path, (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())


def checked_file(folder, name):
    require(re.fullmatch(NAME + r'\.blk', name), 'Invalid BLK filename')
    path = folder / name
    require(path.is_file() and not path.is_symlink(), f'Invalid input: {name}')
    return path


def inputs(args):
    catalog_path = Path(args.catalog).resolve()
    output = Path(args.input).resolve()
    manifest_body = (output / 'build-manifest.json').read_bytes()
    manifest = json.loads(manifest_body)
    catalog = read_json(catalog_path)
    candidates = manifest['candidates']
    tasks = catalog['tasks']
    require(candidates and len(candidates) == len(tasks), 'Candidate/task count mismatch')
    ids = [task['id'] for task in tasks]
    require(len(ids) == len(set(ids)) and all(re.fullmatch(NAME, x) for x in ids), 'Invalid/duplicate task IDs')
    require({x['difficulty'] for x in candidates} == set(ids), 'Difficulty mismatch')
    require(len({x['file'] for x in candidates}) == len(candidates), 'Duplicate BLK filenames')
    for candidate in candidates:
        checked_file(output, candidate['file'])
        require(re.fullmatch(r'[a-f0-9]{64}', candidate['sha256']), 'Invalid digest')
        require(type(candidate['bytes']) is int and candidate['bytes'] > 0, 'Invalid byte length')
    require(re.fullmatch(NAME, args.archive_folder) and re.fullmatch(NAME, args.archive_stem), 'Invalid archive names')
    require(args.public_prefix.startswith(HOST_PREFIX), 'Unsupported public host/base')
    suffix = args.public_prefix[len(HOST_PREFIX):]
    require(re.fullmatch(r'[a-z0-9][a-z0-9-]*/', suffix), 'Expected one public resource directory')
    require(urlsplit(args.public_prefix).query == '', 'Query is not a resource prefix')
    return catalog_path, output, catalog, manifest, sha(manifest_body)


def make_zip(entries):
    """Verify actual unzip, readability and permissions as UID 1000 on tmpfs."""
    require(os.geteuid() in (0, 1000), 'Run as root or ordinary UID 1000 for archive verification')
    def normal_user():
        os.umask(0o022)
        if os.geteuid() == 0:
            os.setgroups([])
            os.setgid(1000)
            os.setuid(1000)
    with tempfile.TemporaryDirectory(prefix='wt-mission-package-', dir='/dev/shm') as folder:
        folder = Path(folder)
        folder.chmod(0o755)
        archive = folder / 'candidate.zip'
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zipped:
            for name, body, mode in sorted(entries):
                info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = mode << 16
                if stat.S_ISDIR(mode):
                    info.external_attr |= 0x10
                info.compress_type = zipfile.ZIP_DEFLATED
                zipped.writestr(info, body, compresslevel=9)
        archive.chmod(0o644)
        unpack = folder / 'unpacked'
        unpack.mkdir(mode=0o755)
        if os.geteuid() == 0:
            os.chown(unpack, 1000, 1000)
        expected = {name.rstrip('/'): {'sha256': sha(body), 'directory': stat.S_ISDIR(mode)} for name, body, mode in entries}
        expected_path = folder / 'expected.json'
        expected_path.write_text(json.dumps(expected), encoding='utf-8')
        expected_path.chmod(0o644)
        subprocess.run(['unzip', '-qq', str(archive), '-d', str(unpack)], preexec_fn=normal_user, check=True)
        verifier = '''import json,hashlib,os,stat,sys
from pathlib import Path
root=Path(sys.argv[1]); expected=json.loads(Path(sys.argv[2]).read_text())
assert os.geteuid()==1000
paths={p.relative_to(root).as_posix():p for p in root.rglob('*')}
assert set(paths)==set(expected)
for name,record in expected.items():
 p=paths[name]; assert not p.is_symlink()
 assert p.is_dir()==record['directory']
 assert stat.S_IMODE(p.stat().st_mode)==(0o755 if p.is_dir() else 0o644)
 if p.is_file(): assert hashlib.sha256(p.read_bytes()).hexdigest()==record['sha256']
'''
        subprocess.run([sys.executable, '-c', verifier, str(unpack), str(expected_path)], preexec_fn=normal_user, check=True)
        return archive.read_bytes(), expected


def stage(args, output, catalog, manifest, manifest_sha):
    parent = output.parent
    published = read_json(parent / 'public-files-manifest.json')
    receipt = read_json(parent / 'zip-validation.json')
    require(published['buildManifestSha256'] == manifest_sha, 'Build changed since package validation')
    require(receipt['buildManifestSha256'] == manifest_sha and receipt['contentsVerified'] is True and receipt['extractedAsUID'] == 1000, 'Missing ordinary-user verification')
    expected = {c['file'].removesuffix('.blk') + '.' + c['sha256'][:16] + '.blk': c for c in manifest['candidates']}
    zip_name = receipt['file']
    require(re.fullmatch(re.escape(args.archive_stem) + r'\.[a-f0-9]{16}\.zip', zip_name), 'Invalid ZIP filename')
    require(zip_name == args.archive_stem + '.' + receipt['sha256'][:16] + '.zip', 'ZIP digest name mismatch')
    expected[zip_name] = receipt
    items = published['files']
    require(len(items) == len(expected) and {x['file'] for x in items} == set(expected), 'Public manifest file set mismatch')
    require({task['url'] for task in catalog['tasks']} | {catalog['zipURL']} == {args.public_prefix + name for name in expected}, 'Catalog/manifest URLs differ')
    for task in catalog['tasks']:
        candidate = next(c for c in manifest['candidates'] if c['difficulty'] == task['id'])
        require(task['url'] == args.public_prefix + candidate['file'].removesuffix('.blk') + '.' + candidate['sha256'][:16] + '.blk', 'Task URL identity mismatch')
    destination = STAGE_ROOT / args.public_prefix[len(HOST_PREFIX):].rstrip('/')
    require(not destination.is_symlink(), 'Symlink stage directory')
    bodies = []
    for item in items:
        require(item['sha256'] == expected[item['file']]['sha256'] and item['bytes'] == expected[item['file']]['bytes'], 'Public record differs from validated input')
        path = parent / 'public-files' / item['file']
        require(path.is_file() and not path.is_symlink(), 'Invalid public file')
        body = path.read_bytes()
        require(sha(body) == item['sha256'] and len(body) == item['bytes'], 'Public byte check failed')
        target = destination / item['file']
        require(not target.is_symlink(), 'Symlink staged file')
        require(not target.exists() or target.read_bytes() == body, 'Immutable staged file collision')
        bodies.append((target, body))
    destination.mkdir(parents=True, exist_ok=True)
    destination.chmod(0o755)
    for target, body in bodies:
        atomic_write(target, body, immutable=True)
    print(json.dumps({'stagedResources': len(items), 'destination': str(destination), 'htmlChanged': False, 'published': False}))


def main(defaults=None, render_context=None):
    defaults = defaults or {}
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ['catalog', 'input', 'readme', 'public-prefix', 'archive-folder', 'archive-stem']:
        parser.add_argument('--' + key, default=defaults.get(key.replace('-', '_')), required=key.replace('-', '_') not in defaults)
    parser.add_argument('--stage', action='store_true')
    args = parser.parse_args()
    catalog_path, output, catalog, manifest, manifest_sha = inputs(args)
    if args.stage:
        stage(args, output, catalog, manifest, manifest_sha)
        return
    source_catalog = catalog_path.read_bytes()
    context = render_context(catalog, manifest) if render_context else {}
    candidates = sorted(manifest['candidates'], key=lambda c: c['file'])
    files, entries = [], [(args.archive_folder + '/', b'', stat.S_IFDIR | 0o755)]
    for candidate in candidates:
        body = checked_file(output, candidate['file']).read_bytes()
        require(sha(body) == candidate['sha256'] and len(body) == candidate['bytes'], 'BLK byte check failed')
        txt = output / (candidate['file'] + '.txt')
        require(not txt.is_symlink() and txt.read_bytes() == body, 'BLK/TXT bytes differ')
        filename = candidate['file'].removesuffix('.blk') + '.' + candidate['sha256'][:16] + '.blk'
        task = next(t for t in catalog['tasks'] if t['id'] == candidate['difficulty'])
        task['url'] = args.public_prefix + filename
        context['MISSION_URL:' + task['id']] = task['url']
        files.append({'file': filename, 'bytes': len(body), 'sha256': sha(body), 'body': body})
        entries.append((args.archive_folder + '/' + candidate['file'], body, stat.S_IFREG | 0o644))
    readme = Path(args.readme).read_text(encoding='utf-8')
    def replacement(match):
        require(match[1] in context, f'Unknown README placeholder: {match[1]}')
        return str(context[match[1]])
    readme = re.sub(r'\{\{([^{}]+)\}\}', replacement, readme)
    require('{{' not in readme or '}}' not in readme, 'Unresolved README placeholder')
    entries.append((args.archive_folder + '/README-zh-CN.txt', readme.encode('utf-8'), stat.S_IFREG | 0o644))
    zipped, verified_entries = make_zip(entries)
    digest = sha(zipped)
    zip_name = args.archive_stem + '.' + digest[:16] + '.zip'
    catalog['zipURL'] = args.public_prefix + zip_name
    files.append({'file': zip_name, 'bytes': len(zipped), 'sha256': digest, 'body': zipped})
    # Validate every output name before replacing the private staging set.
    public = output.parent / 'public-files'
    require(not public.is_symlink(), 'Symlink public staging directory')
    public.mkdir(parents=True, exist_ok=True)
    public.chmod(0o755)
    legacy_names = '|'.join(re.escape(c['file']) for c in candidates)
    mission_stems = '|'.join(re.escape(c['file'].removesuffix('.blk')) for c in candidates)
    allowed = (r'(?:' + legacy_names + r')\.[a-f0-9]{16}\.txt|'
               r'(?:' + mission_stems + r')\.[a-f0-9]{16}\.blk|'
               + re.escape(args.archive_stem) + r'\.[a-f0-9]{16}\.zip')
    for path in public.iterdir():
        require(path.is_file() and not path.is_symlink() and re.fullmatch(allowed, path.name), 'Unexpected public staging input')
    for item in files:
        atomic_write(public / item['file'], item['body'], immutable=True)
    current = {item['file'] for item in files}
    for path in public.iterdir():
        if path.name not in current:
            path.unlink()  # Private build inputs only; --stage preserves old NAS hashes.
    atomic_write(output / 'README-zh-CN.txt', readme.encode('utf-8'))
    records = [{key: item[key] for key in ['file', 'bytes', 'sha256']} for item in files]
    receipt = {'file': zip_name, 'bytes': len(zipped), 'sha256': digest, 'buildManifestSha256': manifest_sha, 'filesMode': '0644', 'directoriesMode': '0755', 'extractedAsUID': 1000, 'filesystem': '/dev/shm tmpfs', 'contentsVerified': True, 'entries': verified_entries}
    json_write(output.parent / 'zip-validation.json', receipt)
    json_write(output.parent / 'public-files-manifest.json', {'buildManifestSha256': manifest_sha, 'files': records})
    require(catalog_path.read_bytes() == source_catalog, 'Catalog changed concurrently; rerun packaging')
    json_write(catalog_path, catalog)
    print(json.dumps({'files': records, 'zipNormalUserReadback': 'passed', 'staged': False, 'published': False}, indent=2))


if __name__ == '__main__':
    main()
