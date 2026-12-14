"""Package the Vietnam air mission using the shared, side-effect-free tool."""
import importlib.util
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('wt_mission_package', ROOT / 'previews/mission-tools/package.py')
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


def context(catalog, manifest):
    policies = json.loads((ROOT / 'data/air-ai-policies.json').read_text())
    scene = json.loads((ROOT / 'data/air-training-scene.json').read_text())
    package.require(set(policies['profiles']) == {task['id'] for task in catalog['tasks']}, 'Air policy/catalog mismatch')
    rows = ['强度 | 敌机数量 | 允许交战的计时秒数 | 存活练习时长（计时秒）']
    for task in catalog['tasks']:
        candidate = next(c for c in manifest['candidates'] if c['difficulty'] == task['id'])
        policy = policies['profiles'][task['id']]
        package.require(candidate['policy'] == policy, 'Air manifest policy is stale; rebuild first')
        package.require(candidate['mapId'] == catalog['mapId'] == scene['mapId'], 'Air map identity mismatch')
        package.require(candidate['level'] == scene['level'], 'Air level mismatch')
        package.require(len(candidate['aiUnits']) == policy['enemyCount'], 'Air enemy count mismatch')
        package.require([unit['releaseSeconds'] for unit in candidate['aiUnits']] == policy['releaseSeconds'], 'Air release timing mismatch')
        for unit in candidate['aiUnits']:
            package.require(unit['activeFromStart'] is True, 'All air enemies must exist at start')
            package.require(unit['aiSkill'] == policies['aiSkill'] == scene['enemyAircraft']['aiSkill'], 'Air skill mismatch')
            package.require(unit['weapons'] == scene['enemyAircraft']['weapons'], 'Air preset mismatch')
            package.require(unit['unitClass'] == scene['enemyAircraft']['unitClass'] == catalog['opponent']['unitClass'], 'Air opponent mismatch')
            package.require(unit['nativeMissileCount'] == scene['enemyAircraft']['nativeMissileCount'] == catalog['opponent']['missilesPerAircraft'], 'Air ammunition mismatch')
            package.require(unit['initialSpeedKmh'] == policies['enemyInitialSpeedKmh'], 'Air initial speed mismatch')
        package.require(candidate['completionRules']['playerAbsenceGraceSeconds'] == policies['playerAbsentGraceSeconds'], 'Air absence grace mismatch')
        rows.append(f"{policy['label']} | {policy['enemyCount']} | {' / '.join(map(str, policy['releaseSeconds']))} | {policy['survivalSeconds']}")
    return {'PROFILE_TABLE': '\n'.join(rows), 'AI_SKILL': policies['aiSkill'], 'MISSILE_COUNT': catalog['opponent']['missilesPerAircraft'], 'MISSILE_NAME': catalog['opponent']['weapon'], 'OPPONENT': catalog['opponent']['label'], 'ABSENCE_GRACE_SECONDS': policies['playerAbsentGraceSeconds'], 'INITIAL_SPEED_KMH': policies['enemyInitialSpeedKmh']}


if __name__ == '__main__':
    package.main({
        'catalog': ROOT / 'data/air-training.json',
        'input': ROOT / 'artifacts/private-cas-ai-research/air-build/output',
        'readme': ROOT / 'previews/air-training/USER-README.txt',
        'public_prefix': 'https://render.mrtreasure.cc/war-thunder-trees/air-training/',
        'archive_folder': 'Air_Vietnam_Training',
        'archive_stem': 'air-vietnam-training',
    }, context)
