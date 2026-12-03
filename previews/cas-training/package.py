"""Package verified BLK candidates and update the workbench's content-addressed links."""
from pathlib import Path
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[2]
source = root / 'previews/cas-training'
output = root / 'artifacts/private-cas-ai-research/cas-build/output'
public = output.parent / 'public-files'
catalog_path = root / 'data/cas-training.json'
catalog = json.loads(catalog_path.read_text())
manifest = json.loads((output / 'build-manifest.json').read_text())
prefix = 'https://render.mrtreasure.cc/war-thunder-trees/cas-training/'
if sys.argv[1:] == ['--stage']:
    destination = Path('/vol1/1000/appdata/nginx/public/resume/muse/war-thunder-trees/cas-training')
    published = json.loads((output.parent / 'public-files-manifest.json').read_text())['files']
    expected = {task['url'].removeprefix(prefix) for task in catalog['tasks']} | {catalog['zipURL'].removeprefix(prefix)}
    assert len(published) == 4 and {item['file'] for item in published} == expected
    # Verify all inputs before making any resource visible; HTML switches later.
    for item in published:
        assert re.fullmatch(r'cas-japan-(?:introduction|standard|pressure)\.blk\.[a-f0-9]{16}\.txt|cas-japan-training\.[a-f0-9]{16}\.zip', item['file'])
        body = (public / item['file']).read_bytes()
        assert len(body) == item['bytes'] and hashlib.sha256(body).hexdigest() == item['sha256']
        target = destination / item['file']
        assert not target.exists() or target.read_bytes() == body, 'Immutable resource collision'
    destination.mkdir(parents=True, exist_ok=True)
    for item in published:
        target = destination / item['file']
        temporary = target.with_name(target.name + '.next')
        temporary.write_bytes((public / item['file']).read_bytes())
        temporary.chmod(0o644)
        os.replace(temporary, target)
    print(json.dumps({'stagedCASResources': len(published), 'htmlChanged': False}))
    sys.exit(0)
if sys.argv[1:]:
    raise SystemExit('Usage: python3 previews/cas-training/package.py [--stage]')
readme = (source / 'USER-README.txt').read_text()
developer_readme = (source / 'README.md').read_text()
policies = json.loads((root / 'data/cas-ai-policies.json').read_text())
strategy_lines = ['AI策略设计：',
    '双方坦克分为先锋、机动、支援三组，全部开局在场，按状态与战局错时投入。',
    '标准/压力的部分车辆经原生A/C区域再向B推进；A/C仅作路线锚点，不改变B点胜负规则。']
for task in catalog['tasks']:
    profile = policies['profiles'][task['id']]
    offsets = '/'.join(str(value) for value in profile['releaseSeconds'])
    regroup = f"本组损失{profile['regroupLossThreshold']}辆坦克后可重整{profile['regroupSeconds']}秒一次" if profile['regroupEnabled'] else '不启用减员重整'
    strategy_lines.append(f"{task['label']}：三组计划投入{offsets}秒，组内另有错时；{regroup}；对方连续独占B达{profile['recaptureHoldSeconds']}秒可触发一次反夺。")
strategy_lines += [
    '重整保留当前路段；反夺明确转向B。移动和攻击由同一同步调度器按状态下令。',
    f"驻B车辆连续{policies['returnToObjectiveSeconds']}个有效采样秒离开B后会收到返回指令。",
    '这些是参考录像和开源状态机设计的初值，不是已拟合的真人反应时间或已验证的强度。',
    '解释器测试只验证脚本条件与状态；实际寻路、互射、雷达、制导和通路仍待游戏内确认。',
    'GitHub参考：OpenRA/OpenRA、libgdx/gdx-ai、BehaviorTree/BehaviorTree.CPP。',
]
strategy_text = '\n'.join(strategy_lines) + '\n\n'
if 'AI策略设计：\n' in readme:
    readme = re.sub(r'AI策略设计：\n.*?(?=启动方式：)', lambda _: strategy_text, readme, flags=re.S)
else:
    readme = readme.replace('启动方式：', strategy_text + '启动方式：', 1)
files = []
for candidate in manifest['candidates']:
    body = (output / candidate['file']).read_bytes()
    digest = hashlib.sha256(body).hexdigest()
    assert digest == candidate['sha256'] and len(body) == candidate['bytes']
    assert body == (output / (candidate['file'] + '.txt')).read_bytes()
    filename = candidate['file'] + '.' + digest[:16] + '.txt'
    task = next(task for task in catalog['tasks'] if task['id'] == candidate['difficulty'])
    task['url'] = prefix + filename
    readme = re.sub(r'https://render\.mrtreasure\.cc/war-thunder-trees/cas-training/' + re.escape(candidate['file']) + r'\.[a-f0-9]{16}\.txt', task['url'], readme)
    developer_readme = re.sub(r'https://render\.mrtreasure\.cc/war-thunder-trees/cas-training/' + re.escape(candidate['file']) + r'\.[a-f0-9]{16}\.txt', task['url'], developer_readme)
    files.append({'file': filename, 'bytes': len(body), 'sha256': digest, 'body': body})
(source / 'USER-README.txt').write_text(readme)
(source / 'README.md').write_text(developer_readme)
(output / 'README-zh-CN.txt').write_text(readme)

# Explicit UNIX entry modes; never inherit NAS POSIX modes.
with tempfile.TemporaryDirectory(prefix='cas-package-', dir='/dev/shm') as temporary:
    temporary = Path(temporary)
    archive = temporary / 'candidate.zip'
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        entries = [('CAS_Japan_Training/', b'', stat.S_IFDIR | 0o755)]
        entries += [('CAS_Japan_Training/' + item['file'], (output / item['file']).read_bytes(), stat.S_IFREG | 0o644) for item in manifest['candidates']]
        entries.append(('CAS_Japan_Training/README-zh-CN.txt', readme.encode(), stat.S_IFREG | 0o644))
        for name, body, mode in entries:
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = mode << 16
            if stat.S_ISDIR(mode):
                info.external_attr |= 0x10
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, body, compresslevel=9)
    archive.chmod(0o644)
    temporary.chmod(0o755)
    unpack = temporary / 'unpacked'
    unpack.mkdir(mode=0o755)
    uid = 1000 if os.geteuid() == 0 else os.getuid()
    gid = 1000 if os.geteuid() == 0 else os.getgid()
    if os.geteuid() == 0:
        os.chown(unpack, uid, gid)
    def normal_user():
        if os.geteuid() == 0:
            os.setgroups([])
            os.setgid(gid)
            os.setuid(uid)
    subprocess.run(['unzip', '-qq', str(archive), '-d', str(unpack)], preexec_fn=normal_user, check=True)
    verify = 'from pathlib import Path; import os,stat; root=Path(__import__("sys").argv[1]); assert os.geteuid()!=0; paths=list(root.rglob("*")); assert len(paths)==5; [(p.read_bytes() if p.is_file() else None) for p in paths]; assert all(stat.S_IMODE(p.stat().st_mode)==(0o644 if p.is_file() else 0o755) for p in paths)'
    subprocess.run(['python3', '-c', verify, str(unpack)], preexec_fn=normal_user, check=True)
    for name, body, mode in entries:
        if not stat.S_ISDIR(mode):
            assert (unpack / name).read_bytes() == body
    zipped = archive.read_bytes()

digest = hashlib.sha256(zipped).hexdigest()
zip_name = 'cas-japan-training.' + digest[:16] + '.zip'
catalog['zipURL'] = prefix + zip_name
catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
public.mkdir(parents=True, exist_ok=True)
for item in public.iterdir():
    assert item.is_file() and re.fullmatch(r'cas-japan-(?:introduction|standard|pressure)\.blk\.[a-f0-9]{16}\.txt|cas-japan-training\.[a-f0-9]{16}\.zip', item.name), 'Unexpected public staging input'
    item.unlink()
for item in files:
    destination = public / item['file']
    destination.write_bytes(item.pop('body'))
    destination.chmod(0o644)
(public / zip_name).write_bytes(zipped)
(public / zip_name).chmod(0o644)
files.append({'file': zip_name, 'bytes': len(zipped), 'sha256': digest})
(output.parent / 'public-files-manifest.json').write_text(json.dumps({'files': files}, indent=2) + '\n')
(output.parent / 'zip-validation.json').write_text(json.dumps({'file': zip_name, 'sha256': digest, 'filesMode': '0644', 'directoriesMode': '0755', 'extractedAsUID': uid, 'filesystem': '/dev/shm tmpfs', 'contentsVerified': True}, indent=2) + '\n')
print(json.dumps({'files': files, 'zipNormalUserReadback': 'passed'}, indent=2))
