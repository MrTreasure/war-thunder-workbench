"""Small offline regression suite for archive verification and atomic publication."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('safe_extract', HERE / 'datamine-safe-extract.py')
extractor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extractor)
COMMIT = 'a' * 40


def git_hash(kind, body):
    return hashlib.sha1(f'{kind} {len(body)}\0'.encode() + body).hexdigest()


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='datamine-sync-test-')
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.root = self.base / 'root'
        self.trees = self.base / 'trees'
        self.trees.mkdir()
        blob = b'2.62.0.27\n'
        self.files = {'version': blob}
        root_entries = [{'path': 'version', 'mode': '100644', 'type': 'blob', 'size': len(blob), 'sha': git_hash('blob', blob)}]
        for subtree in extractor.SUBTREES:
            tree_sha = git_hash('tree', b'')
            root_entries.append({'path': subtree, 'mode': '040000', 'type': 'tree', 'sha': tree_sha})
            (self.trees / f'{subtree}.json').write_text(json.dumps({'sha': tree_sha, 'url': extractor.API + tree_sha, 'truncated': False, 'tree': []}))
        (self.trees / 'root.json').write_text(json.dumps({'sha': COMMIT, 'url': extractor.API + COMMIT, 'truncated': False, 'tree': root_entries}))
        self.archive = self.base / 'test.tar.gz.part'
        self.root.mkdir()
        self.previous = b'{"old":"pointer"}\n'
        (self.root / 'current.json').write_bytes(self.previous)

    def pack(self, special=None, wrong=False):
        with tarfile.open(self.archive, 'w:gz') as archive:
            for path, body in self.files.items():
                body = b'0.00.0.00\n' if wrong else body
                member = tarfile.TarInfo(f'War-Thunder-Datamine-{COMMIT}/{path}')
                member.size = len(body)
                archive.addfile(member, io.BytesIO(body))
            if special:
                archive.addfile(special)

    def run_sync(self):
        return subprocess.run(['node', str(HERE / 'sync-datamine-source.mjs'), '--commit', COMMIT,
                               '--root', str(self.root), '--archive', str(self.archive), '--tree-dir', str(self.trees)],
                              capture_output=True, text=True, timeout=20)

    def assert_failed(self):
        result = self.run_sync()
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertEqual((self.root / 'current.json').read_bytes(), self.previous)
        self.assertFalse((self.root / 'snapshots' / COMMIT).exists())
        self.assertFalse((self.root / '.sync.lock').exists())

    def test_part_gzip_success_and_reuse_without_archive(self):
        self.pack()
        result = self.run_sync()
        self.assertEqual(result.returncode, 0, result.stderr)
        snapshot = self.root / 'snapshots' / COMMIT
        manifest = json.loads((snapshot / 'manifest.json').read_bytes())
        self.assertEqual(manifest['fileCount'], 1)
        proof = json.loads((snapshot / 'version.source.json').read_bytes())
        self.assertEqual(proof['gitBlobSha1'], git_hash('blob', self.files['version']))
        self.archive.unlink()
        result = self.run_sync()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('reused-ready', result.stdout)
        self.assertNotIn('hash-archive', result.stdout)

    def test_tool_managed_archive_removed_after_success(self):
        self.pack()
        archives = self.root / 'archives'
        archives.mkdir()
        cached = archives / f'{COMMIT}.tar.gz'
        self.archive.rename(cached)
        result = subprocess.run(['node', str(HERE / 'sync-datamine-source.mjs'), '--commit', COMMIT,
                                 '--root', str(self.root), '--tree-dir', str(self.trees)],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(cached.exists())
        manifest = json.loads((self.root / 'snapshots' / COMMIT / 'manifest.json').read_bytes())
        self.assertEqual(manifest['archive']['mode'], 'mirror-cache')
        self.assertTrue(manifest['archive']['sha256'])

    def test_wrong_blob_preserves_pointer(self):
        self.pack(wrong=True)
        self.assert_failed()

    def test_traversal_rejected_even_outside_selected_scope(self):
        self.pack(tarfile.TarInfo(f'War-Thunder-Datamine-{COMMIT}/../escape'))
        self.assert_failed()
        self.assertFalse((self.root / 'escape').exists())

    def test_symlink_rejected(self):
        link = tarfile.TarInfo(f'War-Thunder-Datamine-{COMMIT}/unselected-link')
        link.type = tarfile.SYMTYPE
        link.linkname = '/etc/passwd'
        self.pack(link)
        self.assert_failed()

    def test_truncated_metadata_preserves_pointer(self):
        self.pack()
        path = self.trees / 'aces.vromfs.bin_u.json'
        value = json.loads(path.read_text())
        value['truncated'] = True
        path.write_text(json.dumps(value))
        self.assert_failed()

    def test_missing_offline_tree_does_not_download(self):
        self.pack()
        (self.trees / 'aces.vromfs.bin_u.json').unlink()
        self.assert_failed()

    def test_ready_manifest_change_rejected(self):
        self.pack()
        self.assertEqual(self.run_sync().returncode, 0)
        self.previous = (self.root / 'current.json').read_bytes()
        manifest = self.root / 'snapshots' / COMMIT / 'manifest.json'
        manifest.write_bytes(manifest.read_bytes() + b' ')
        result = self.run_sync()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.root / 'current.json').read_bytes(), self.previous)

    def test_mirror_disables_proxy_environment_and_curl_config(self):
        code = """
        import assert from 'node:assert/strict';
        import {curlArguments,cleanEnvironment} from './scripts/sync-datamine-source.mjs';
        const args=curlArguments('https://gh-proxy.com/https://github.com/x/y/archive/a.tar.gz','unused','http://bad-proxy:7897');
        assert.equal(args[0],'-q');
        assert.equal(args[args.indexOf('--noproxy')+1],'*');
        assert.equal(args[args.indexOf('--proxy')+1],'');
        assert.equal(args[args.indexOf('--max-filesize')+1],'8589934592');
        const metadata=curlArguments('https://api.github.com/repos/gszabi99/War-Thunder-Datamine/git/trees/a','unused');
        assert.equal(metadata[metadata.indexOf('--max-filesize')+1],'40000000');
        assert.deepEqual(cleanEnvironment({HTTPS_PROXY:'bad',http_proxy:'bad',ALL_PROXY:'bad',NO_PROXY:'bad',PATH:'ok'}),{PATH:'ok'});
        """
        result = subprocess.run(['node', '--input-type=module', '-e', code], cwd=HERE.parent, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == '__main__':
    unittest.main()
