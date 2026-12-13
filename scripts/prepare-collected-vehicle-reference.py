"""Prepare local canonical records from this run's verified snapshots; never publish.

Use --allow-partial only for a review build while the full collection continues.
HTTP failures retain previous canonical records and their original provenance.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
from shutil import which
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]

def load_script(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def atomic(path, data):
    temp = path.with_suffix('.json.next')
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    temp.replace(path)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collection', type=Path, required=True)
    parser.add_argument('--trees-file', type=Path, help='Include a candidate tree when staging newly discovered vehicles')
    parser.add_argument('--trees-collection', type=Path, help='Verify separately collected Wiki tree prices in staging mode')
    parser.add_argument('--staging-only', action='store_true', help='Write reviewed performance/loadouts patch under artifacts without changing canonical data')
    parser.add_argument('--allow-partial', action='store_true')
    args = parser.parse_args()
    directory = args.collection.resolve()
    if ROOT / 'artifacts' not in directory.parents:
        parser.error('Use the ignored local capture directory')
    if (args.trees_file or args.trees_collection) and not args.staging_only:
        parser.error('Candidate trees are only supported in staging mode')
    trees_collection = args.trees_collection
    if not trees_collection and args.trees_file:
        sibling = args.trees_file.resolve().parent / 'trees'
        if (sibling / 'manifest.json').is_file():
            trees_collection = sibling
    manifest = json.loads((directory / 'manifest.json').read_text())
    if manifest['state'] != 'complete' and not args.allow_partial:
        parser.error('Full collection is not complete; canonical records remain unchanged')
    node = which('node')
    if not node and (not args.staging_only or manifest.get('fullRefresh')):
        parser.error('Node.js must be on PATH for offline staging; the collection can be reused without fetching again')
    reference = load_script('wiki_reference', 'wiki-vehicle-reference.py')
    def units_from(path):
        trees = json.loads(path.read_text())
        return {unit['id']: (category, unit) for category, countries in trees['trees'].items()
                for tree in countries.values() if tree for rank in tree['ranks']
                for node in rank['research'] + rank['special'] for unit in node['members']}
    units = units_from(ROOT / 'data/trees.json')
    if args.trees_file:
        units.update(units_from(args.trees_file))
    categories = {uid: category for uid, (category, _) in units.items()}
    if manifest.get('scopeVehicleIds'):
        scope=manifest['scopeVehicleIds']
        if any(uid not in categories for uid in scope):raise ValueError('Unknown scoped vehicle')
        categories={uid:categories[uid] for uid in scope}
    patch, issues, statuses = {}, [], {'performance':{},'loadouts':{},'firingAngles':{}}
    stage_all = args.staging_only and manifest.get('fullRefresh')
    stage_mods = load_script('staged_wiki_modifications', 'modifications.py') if stage_all else None
    stage_layout = load_script('staged_wiki_presentation', 'modification-presentation.py') if stage_all else None
    staged_costs, staged_layouts = {}, {}
    snapshot_count = 0
    parsed_dir = directory / 'parsed'
    parsed_dir.mkdir(exist_ok=True)
    for uid, category in categories.items():
        key = 'units/' + uid
        proof = manifest['sources'].get(key)
        if not proof:
            issues.append({'id':uid,'type':'missing_snapshot'})
            continue
        final_url = urlparse(proof.get('finalUrl') or proof['url'])
        if manifest.get('fullRefresh') and (final_url.scheme != 'https' or
                final_url.netloc.lower() != 'wiki.warthunder.com' or
                final_url.path.rstrip('/').casefold() != ('/unit/' + uid).casefold()):
            issues.append({'id':uid,'type':'unexpected_vehicle_page','url':proof.get('finalUrl')})
            continue
        raw = gzip.decompress((directory / (key + '.html.gz')).read_bytes())
        if len(raw) != proof.get('bytes') or hashlib.sha256(raw).hexdigest() != proof.get('sha256'):
            raise ValueError('Capture byte/hash mismatch: ' + uid)
        snapshot_count += 1
        try:
            cached = parsed_dir / (uid + '.json')
            value = json.loads(cached.read_text()) if cached.exists() else None
            combat_missing = category == 'ground' and value and value.get('performance',{}).get('groundCombat',{}).get('parserVersion') != reference.GROUND_COMBAT_VERSION
            equipment_missing = value and value.get('performance',{}).get('equipment',{}).get('parserVersion') != reference.EQUIPMENT_VERSION
            angles_missing = value and value.get('performance',{}).get('firingAngles',{}).get('parserVersion') != reference.FIRING_ANGLES_VERSION
            if not value or combat_missing or equipment_missing or angles_missing or any(value.get(field,{}).get('parserVersion') != reference.PARSER_VERSION or value.get(field,{}).get('htmlSha256') != proof['sha256'] for field in ('performance','loadouts')):
                value = reference.parse_reference(raw,uid,category,proof)
                atomic(cached,value)
            patch[uid] = value
            for field, record in (('performance', value['performance']), ('loadouts', value['loadouts']), ('firingAngles', value['performance']['firingAngles'])):
                status=record['status'];statuses[field][status]=statuses[field].get(status,0)+1
                if status=='parse_failed':issues.append({'id':uid,'type':field+'_parse_failed'})
        except (ValueError,KeyError,TypeError) as error:
            issues.append({'id':uid,'type':type(error).__name__})
        if snapshot_count % 100 == 0:
            print(json.dumps({'state':'parsing','parsed':snapshot_count,'total':len(categories),'issues':len(issues)}),flush=True)
        if stage_mods:
            try:
                html = raw.decode('utf-8')
                costs = stage_mods.normalize(stage_mods.extract(html, uid), units[uid][1])
                costs['checkedAt'] = proof['checkedAt']
                staged_costs[uid] = costs
                layout = stage_layout.extract_html(html, uid)
                if layout and layout[0].casefold() == uid.casefold():
                    staged_layouts[uid] = {**layout[1], 'checkedAt':proof['checkedAt']}
                elif layout or costs['items']:
                    issues.append({'id':uid,'type':'unverified_modification_layout'})
            except (ValueError, KeyError, TypeError) as error:
                issues.append({'id':uid,'type':'modification_costs_'+type(error).__name__})
    details_ready = False
    if stage_all:
        atomic(directory / 'modification-costs-candidate.json', staged_costs)
        atomic(directory / 'modification-layouts-candidate.json', staged_layouts)
        details_cmd = [node, str(ROOT / 'scripts/prepare-vehicle-details.mjs'),
                       '--units-dir=' + str(directory / 'units'), '--collection-manifest=' + str(directory / 'manifest.json'),
                       '--output=' + str(directory / 'wiki-details-candidate.json'),
                       '--research-output=' + str(directory / 'research-costs-candidate.json')]
        if trees_collection:
            details_cmd.extend(('--trees-dir=' + str(trees_collection / 'trees'),
                                '--trees-collection-manifest=' + str(trees_collection / 'manifest.json')))
        details_result = subprocess.run(details_cmd, cwd=ROOT, check=False)
        details_ready = details_result.returncode == 0
        if not details_ready:
            issues.append({'type':'wiki_details_need_review'})
    patch_path = directory / 'vehicle-reference-patch.json'
    atomic(patch_path,{'schemaVersion':1,'parserVersion':reference.PARSER_VERSION,'vehicles':patch})
    comparison_path = None
    if stage_all and args.trees_file:
        comparison_path = directory / ('comparison.json' if len(patch) == len(categories) else f'comparison-partial-{len(patch)}.json')
        with TemporaryDirectory(dir=directory, prefix='comparison-') as temporary:
            candidate = Path(temporary) / comparison_path.name
            compare_cmd = [node, str(ROOT / 'scripts/compare-collected-vehicle-reference.mjs'),
                           '--trees=' + str(args.trees_file), '--reference=' + str(patch_path),
                           '--modifications=' + str(directory / 'modification-costs-candidate.json'),
                           '--output=' + str(candidate)]
            if details_ready:
                compare_cmd.extend(('--wiki-details=' + str(directory / 'wiki-details-candidate.json'),
                                    '--research=' + str(directory / 'research-costs-candidate.json')))
            if subprocess.run(compare_cmd, cwd=ROOT, check=False).returncode:
                comparison_path = None
                issues.append({'type':'comparison_need_review'})
            else:
                candidate.replace(comparison_path)
    source_times = [manifest['sources']['units/'+uid]['checkedAt'] for uid in patch]
    reference_report = {'state':'complete' if len(patch)==len(categories) and not issues else 'needs_review',
                        'total':len(categories),'verifiedSnapshots':snapshot_count,'prepared':len(patch),
                        'statuses':statuses,'issues':issues,'sourceTimeMin':min(source_times) if source_times else None,
                        'sourceTimeMax':max(source_times) if source_times else None,
                        'networkRequestsNeeded':manifest.get('networkRequestsNeeded'),
                        'reusedVerifiedSnapshots':manifest.get('reusedVerifiedSnapshots'),
                        'comparison':comparison_path.name if comparison_path else None,
                        'productionPublished':False}
    atomic(directory / 'reference-report.json',reference_report)
    print(json.dumps({**reference_report, 'issues': len(issues)},ensure_ascii=False),flush=True)
    if args.staging_only:
        if len(patch)!=len(categories):raise SystemExit('Incomplete reference patch; canonical unchanged')
        return
    mods = load_script('wiki_modifications', 'modifications.py')
    presentation = load_script('wiki_presentation', 'modification-presentation.py')
    target = ROOT / 'data/modifications.json'
    canonical = json.loads(target.read_text())
    images = ROOT / 'data/modification-presentation.json'
    view = json.loads(images.read_text())
    read = 0
    failures = []
    for key, proof in manifest['sources'].items():
        if not key.startswith('units/'):
            continue
        uid = key.split('/', 1)[1]
        if uid not in mods.units:
            continue
        file = directory / (key + '.html.gz')
        raw = gzip.decompress(file.read_bytes())
        if hashlib.sha256(raw).hexdigest() != proof['sha256']:
            raise ValueError('Capture hash mismatch: ' + uid)
        try:
            result = mods.normalize(mods.extract(raw.decode('utf-8'), uid), mods.units[uid])
            result['checkedAt'] = proof['checkedAt']
            layout = presentation.extract(file)
            if not layout and result['items']:
                raise ValueError('No verified modification layout')
        except Exception as error:
            failures.append({'id': uid, 'type': type(error).__name__})
            continue
        # Completed cost records are reused when fetching a page for missing rewards/layout.
        if not canonical.get(uid, {}).get('itemCostsComplete'):
            canonical[uid] = result
        if layout and uid not in view['layouts']:
            _, value = layout
            value['checkedAt'] = proof['checkedAt']
            view['layouts'][uid] = value
        read += 1
    details_path = ROOT / 'data/vehicle-details.json'
    details = json.loads(details_path.read_text())
    for uid, value in patch.items():
        for field, record in value.items():
            if record['status'] != 'parse_failed':
                vehicle = details['vehicles'].setdefault(uid,{})
                if field == 'performance' and record.get('firingAngles', {}).get('status') == 'parse_failed':
                    last_angles = vehicle.get('performance', {}).get('firingAngles')
                    record = {key: val for key, val in record.items() if key != 'firingAngles'}
                    if last_angles is not None:
                        record['firingAngles'] = last_angles
                vehicle[field] = record
    atomic(details_path,details)
    # No write occurs before every captured object has passed its byte/hash check.
    atomic(target, canonical)
    atomic(images, view)
    # This also rebuilds shared and country-specific image registries from layouts.
    subprocess.run([sys.executable, str(ROOT / 'scripts/modification-presentation.py')], cwd=ROOT, check=True)
    subprocess.run([node, str(ROOT / 'scripts/prepare-vehicle-details.mjs'),
                    '--trees-dir=' + str(directory / 'trees'),
                    '--units-dir=' + str(directory / 'units'),
                    '--collection-manifest=' + str(directory / 'manifest.json'), '--only-missing'], cwd=ROOT, check=True)
    report = {'state': manifest['state'], 'captured': len(manifest['sources']),
              'total': manifest['total'], 'preparedModificationCards': read,
              'parseFailures': failures, 'productionPublished': False}
    atomic(directory / 'preparation.json', report)
    print(json.dumps(report))
    if failures:
        raise SystemExit('Some captured cards need review; their old records were retained')

if __name__ == '__main__':
    main()
