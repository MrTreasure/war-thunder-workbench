"""Package the fixed-aircraft local CAS candidate with the shared ZIP verifier."""
import importlib.util
import json
from pathlib import Path
import re
import stat
import sys

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('mission_package', ROOT / 'previews/mission-tools/package.py')
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


def main():
    package.require(sys.argv[1:] in ([], ['--stage']), 'Usage: package-local.py [--stage]')
    output = ROOT / 'artifacts/private-cas-ai-research/cas-build/local-output'
    manifest = package.read_json(output / 'manifest.json')
    items = manifest['items']
    package.require(len(items) == 2 and {item['diagnostic'] for item in items} == {False, True}, 'Expected training and movement-check missions')
    folder = 'CAS_Japan_Solo_Su30MKK'
    entries = [(folder + '/', b'', stat.S_IFDIR | 0o755)]
    files = []
    for item in items:
        name = item['file']
        package.require(re.fullmatch(r'cas-japan-solo-su30mkk-(?:standard|movement-check)\.[a-f0-9]{16}\.blk', name), 'Unexpected local mission filename')
        source = output / name
        package.require(not source.is_symlink(), 'Symlink mission input')
        body = source.read_bytes()
        package.require(len(body) == item['bytes'] and package.sha(body) == item['sha256'], 'Local mission hash mismatch')
        if not item['diagnostic']:
            entries.append((folder + '/' + name, body, stat.S_IFREG | 0o644))
        files.append({'file': name, 'sha256': item['sha256'], 'bytes': len(body), 'body': body})
    entries.append((folder + '/README-zh-CN.txt', (ROOT / 'previews/cas-training/LOCAL-README.txt').read_bytes(), stat.S_IFREG | 0o644))
    body, evidence = package.make_zip(entries)
    archive = 'cas-japan-solo-su30mkk.' + package.sha(body)[:16] + '.zip'
    package.atomic_write(output / archive, body, immutable=True)
    files.append({'file': archive, 'sha256': package.sha(body), 'bytes': len(body), 'body': body})
    receipt = {'files': [{k: v for k, v in item.items() if k != 'body'} for item in files],
               'ordinaryUserExtraction': 1000, 'fileMode': '0644', 'directoryMode': '0755', 'contentsVerified': True,
               'entries': evidence}
    package.json_write(output / 'package-validation.json', receipt)
    if sys.argv[1:] == ['--stage']:
        destination = package.STAGE_ROOT / 'cas-training'
        package.require(not destination.is_symlink(), 'Symlink publish input')
        destination.mkdir(parents=True, exist_ok=True)
        for item in files:
            package.atomic_write(destination / item['file'], item['body'], immutable=True)
    print(json.dumps({k: v for k, v in receipt.items() if k != 'entries'}, ensure_ascii=False))


if __name__ == '__main__':
    main()
