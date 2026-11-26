"""Read-only documentation checks. Run from any directory; no game/test boot."""
import argparse
import hashlib
import json
import re
import struct
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--shared-root', type=Path, required=True,
                    help='Existing singularity checkout containing the recorded shared source commit')
parser.add_argument('--current-app-root', type=Path, default=ROOT,
                    help='Current app evidence tree to compare; defaults to this checkout')
parser.add_argument('--strict-current', action='store_true',
                    help='Fail on any current evidence drift; required before downstream source work')
parser.add_argument('--report', type=Path, help='Write historical proof and current drift as JSON')
args = parser.parse_args()
load = lambda path: json.loads(path.read_text())
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
inventory = load(HERE / 'compatibility.json')
assert inventory['baseline_commit'] == inventory['dispatch_head']
shared = inventory['shared_root_baseline']
assert re.fullmatch(r'[0-9a-f]{40}', shared['commit'])

def committed(repo, commit, path):
    return subprocess.check_output(['git', 'show', f'{commit}:{path}'], cwd=repo)

# Historical facts are proved against recorded commits, never today's checkout.
# Shared source has its own exact commit; an arbitrary root HEAD is not evidence.
def evidence_source(path):
    if path.startswith('../../'):
        assert path == '../../' + shared['path'], path
        return args.shared_root, shared['commit'], shared['path']
    assert not path.startswith('../'), path
    return ROOT, inventory['baseline_commit'], path

observed = {}
drift_by_path = {}

def record_current(path, commit, expected):
    repo, _, source = evidence_source(path)
    current = args.shared_root / source if path.startswith('../../') else args.current_app_root / source
    actual = sha(current) if current.is_file() else None
    observed[path] = expected
    if actual != expected:
        drift_by_path[path] = dict(path=path, baseline_commit=commit,
                                   historical_sha256=expected, current_sha256=actual)

def text(path):
    repo, commit, source = evidence_source(path)
    data = committed(repo, commit, source)
    record_current(path, commit, hashlib.sha256(data).hexdigest())
    return data.decode()

for repo, commit in [(ROOT, inventory['baseline_commit']), (args.shared_root, shared['commit'])]:
    assert subprocess.check_output(['git', 'cat-file', '-t', commit], cwd=repo, text=True).strip() == 'commit'
for item in inventory['evidence']:
    repo, commit, source = evidence_source(item['path'])
    assert hashlib.sha256(committed(repo, commit, source)).hexdigest() == item['sha256'], item['path']
    record_current(item['path'], commit, item['sha256'])
assert inventory['authorization']['architecture_selected'] is True
assert not any(value for key, value in inventory['authorization'].items() if key != 'architecture_selected')
assert inventory['architecture_selection']['primary'] == 'starter'
assert inventory['architecture_selection']['primary_designs'] == 16
assert inventory['architecture_selection']['additional_finite_generation_budget'] is None

budget = load(ROOT / 'docs/art/house-redraw-2015/budget.json')
assert budget['generation_authorized'] is budget['reference_submission_authorized'] is True
assert budget['pilot']['authorized'] is True
assert budget['house_allocation'] == budget['proposed_maximum_generated_outputs'] == 12
assert sum(stage['max_calls'] * stage['outputs_per_call'] for stage in budget['stages']) == 12
assert budget['pricing']['proposed_spend_ceiling_generations'] == 12
assert budget['art_accepted'] is False
assert budget['spent_by_this_preparation'] == budget['generated_outputs_by_this_preparation'] == 0
execution = budget['current_execution']
assert execution['initial_allocation_generations'] == 12
for key in ['charged_generations', 'remaining_generations', 'paid_submissions',
            'confirmed_charged_submissions', 'pending_expected_generations_reserved',
            'unreserved_remaining_generations']:
    assert type(execution[key]) is int and execution[key] >= 0, key
assert execution['charged_generations'] + execution['remaining_generations'] == 12
completed = execution['completed_records']
assert completed, 'Retain the original rejected pilot receipt'
first = completed[0]
assert (first['object_id'], first['background_job_id'], first['raw_sha256']) == (
    '2afe48ed-554a-4301-a141-f12f08e69299', 'f6d1a4e5-828a-4431-993a-f26fc88ccd40',
    '661d74af55fef4914b9a62da7219cd839671e748d0fb03e6b0c9af45503bbb0b')
assert first['charged_generations'] == 1 and first['art_accepted'] is False
assert first['native_size'] == [112, 112] and first['bottom_padding_rows'] == 18
for receipt in completed:
    assert type(receipt['charged_generations']) is int and receipt['charged_generations'] >= 0
    assert receipt['charge_reconciled'] is True
    assert receipt['balance_before'] - receipt['balance_after'] == receipt['charged_generations']
assert sum(receipt['charged_generations'] for receipt in completed) == execution['charged_generations']
assert sum(receipt['charged_generations'] > 0 for receipt in completed) == execution['confirmed_charged_submissions']
assert execution['pending_expected_generations_reserved'] <= execution['remaining_generations']
assert execution['remaining_generations'] - execution['pending_expected_generations_reserved'] == execution['unreserved_remaining_generations']
pending = execution.get('pending_submission')
if pending:
    assert pending['charge_reconciled'] is False
    assert type(pending['expected_generations']) is int and pending['expected_generations'] > 0
    assert pending['expected_generations'] == execution['pending_expected_generations_reserved']
else:
    assert execution['pending_expected_generations_reserved'] == 0
assert execution['paid_submissions'] == len(completed) + int(bool(pending))
records = completed + ([pending] if pending else [])
provider_ids = [record.get('object_id') or record.get('generation_id') for record in records]
job_ids = [record['background_job_id'] for record in records]
assert all(provider_ids) and len(set(provider_ids)) == len(provider_ids), 'Duplicate provider operation'
assert len(set(job_ids)) == len(job_ids), 'Duplicate background job receipt'
assert execution['balance_before'] - execution['balance_after'] == execution['charged_generations']
assert execution['charge_reconciled'] is True
assert execution['art_accepted'] is execution['published'] is False
preflight_path = 'docs/art/house-redraw-2015/references/operator-preflight.json'
preflight = load(ROOT / preflight_path)
historical_preflight = json.loads(text(preflight_path))
for field in ['verified_on', 'paid_calls', 'source_reads', 'public_schema', 'recommended_edit', 'operator_script']:
    assert preflight[field] == historical_preflight[field], field
assert preflight['proposal']['pilot_submitted'] is False
assert preflight['proposal']['separate_house_allocation_approved'] is True
assert preflight['current_execution'] == execution

starter = text('src/app/shared/config/home/starter-home.config.ts')
families = [(k, re.findall(r"'([^']+)'", v)) for k, v in re.findall(r'    (\w+): \[([^\]]+)\]', starter)]
assert [(s['theme'], s['species_line']) for s in inventory['starters']] == families
assert len(families) == 16
assert sum(len(f) for _, f in families) == 46
partners = re.findall(r"^    '([^']+)',", text('src/app/features/story/config/partner-registry.ts'), re.M)
assert [p['species'] for p in inventory['partners']] == partners
assert len(set(partners)) == 30
spec_mapping = dict(re.findall(r"^            (\w+): '([^']+)',", text('src/app/shared/config/home/starter-home.config.spec.ts'), re.M))
friends = text('src/app/shared/config/zones/friend-areas.config.ts')
rt = dict(re.findall(r"^    (\w+): '([^']+)',", friends.split('export const TYPE_FALLBACK_ZONE')[0], re.M))
fallback = {k.strip("'"): v for k, v in re.findall(r"^    (\w+|'\?\?\?'): '([^']+)',", friends.split('export const TYPE_FALLBACK_ZONE')[1], re.M)}
terrain = text('src/app/shared/config/terrain-registry.ts')
zones = re.findall(r"'([^']+)'", terrain.split('export const HOME_ZONE_IDS = [')[1].split(']')[0])
assert [z['id'] for z in inventory['home_zones']] == zones
assert len(zones) == 14
for partner in inventory['partners']:
    species, zone = partner['species'], partner['initial_zone']
    assert zone == spec_mapping[species]
    assert zone == (rt[species] if species in rt else fallback[partner['fallback_type']])
    assert partner['basis'] == ('own_rt_row' if species in rt else 'own_primary_type_fallback')
assert set(spec_mapping.values()) == set(zones)
assert {f['type']: f['zone'] for f in inventory['primary_type_fallbacks']} == fallback
for f in inventory['primary_type_fallbacks']:
    assert f['authored_home'] == (f['zone'] in zones)
    assert f['result'] == (f['zone'] if f['authored_home'] else None)
all_zones = re.findall(r"slug: '([^']+)'", text('src/app/shared/config/zones/zone-registry.generated.ts'))
assert inventory['other_registered_zones']['ids'] == [z for z in all_zones if z not in zones]
camps = re.findall(r"\| '([^']+)'", terrain.split('export type CampId =')[1].split(';')[0])
assert set(camps) == {c['id'] for c in inventory['legacy_camps']}
assert len(camps) == 7
for ground in inventory['home_zones'] + inventory['legacy_camps']:
    m = json.loads(text(ground['map']))
    station = next(o for layer in m['layers'] if layer['name'] == 'Stations' for o in layer['objects'] if o['name'] == 'house')
    assert ground['door_point_px'] == {'x': station['x'], 'y': station['y']}
    assert ground['initial_partners'] == [p for p in partners if spec_mapping[p] == ground['id']]
assert inventory['counts'] == dict(starter_lines=16, starter_line_species=46, partner_candidates=30, home_zones=14, legacy_camps=7, registered_terrains=21, all_registered_zones=len(all_zones), other_registered_zones=len(all_zones)-14)
for label, n in [('literal_zone', 14), ('starter', 16)]:
    assert inventory['estimates'][label] == dict(designs=n, source_sheets=2*n, atlas_frames=24*n)
assert inventory['estimates']['zone_with_hero_trim']['starter_appearance_combinations'] == 14*16
assert inventory['estimates']['grouped_zone']['mapping'] is None
ids = inventory['identifier_proposal']
assert ids['zone_codes'] == {z: f'{i:02d}' for i, z in enumerate(zones, 1)}
assert ids['hero_codes'] == {s['theme']: f'{i:02d}' for i, s in enumerate(inventory['starters'], 1)}
assert max(len(f'h1z{z}h{h}') for z in ids['zone_codes'].values() for h in ['00', *ids['hero_codes'].values()]) == ids['max_length'] <= 32
assert 'HomeStructureSchema = z.string().min(1).max(32)' in text('../../libs/pmd-shared/pmd-contracts/src/home.ts')

manifest = {s['key']: s for s in json.loads(text('src/testing/fixtures/objects-manifest.json'))['sheets']}
for s in inventory['starters']:
    assert [manifest[s['sheet']]['frame_width'], manifest[s['sheet']]['frame_height']] == inventory['geometry']['starter_tents']['native_frame_px']
assert [manifest['Tent.Flip']['frame_width'], manifest['Tent.Flip']['frame_height']] == [80, 80]
assert [manifest['House_Normal.None']['frame_width'], manifest['House_Normal.None']['frame_height']] == [112, 112]
assert inventory['geometry']['starter_tents']['display_px'] == [80, 80]
assert inventory['geometry']['starter_tents']['footprint_cells'] == [3, 2]
assert inventory['geometry']['house']['display_px'] == [112, 112]
assert inventory['geometry']['house']['footprint_cells'] == [5, 3]
assert inventory['geometry']['house']['door_anchor_canvas_boundary_px'] == [56, 112]
assert inventory['sheet_contract']['sheet_px'] == [448, 336]
assert inventory['sheet_contract']['frame_px'] == [112, 112]
assert inventory['sheet_contract']['rows'] == ['closed', 'ajar', 'open']
assert inventory['sheet_contract']['columns'] == 4
ref = ROOT / 'docs/art/house-redraw-2015/references'
checksums = load(ref / 'checksums.json')['files']
historical_checksums = json.loads(text('docs/art/house-redraw-2015/references/checksums.json'))['files']
assert {entry['file'] for entry in checksums} == {entry['file'] for entry in historical_checksums}
for original in historical_checksums:
    if original['file'] != 'operator-preflight.json':
        assert next(entry for entry in checksums if entry['file'] == original['file']) == original
# The pack's images and PixelLab's OpenAPI copy left the repository on
# 2026-11-25 (epic 74: third-party art); their rows stay as the record.
REMOVED_REFERENCES = {'House_Normal.None.png', 'home-ground-spring.png', 'luminous-spring-frame0.png',
                      'pixellab-openapi-20261015.json', 'yard-2d-night.png', 'yard-2d-noon.png', 'yard-3d.png'}  # gitleaks:allow (file names)
for entry in checksums:
    path = ref / entry['file']
    if entry['file'] in REMOVED_REFERENCES and not path.exists():
        continue
    assert path.stat().st_size == entry['bytes']
    assert sha(path) == entry['sha256'], path
    if 'native_dimensions' in entry:
        assert list(struct.unpack('>II', path.read_bytes()[16:24])) == entry['native_dimensions']
# Validate the accepted planning grid examples, not only their checksum.
example = load(ref / 'proposed-sheets.json')
# Recursively find all manifest entries and frame rectangles regardless of envelope.
def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)
entries = [v for v in walk(example) if 'frames_per_row' in v]
assert len(entries) == 2
for entry in entries:
    assert (entry['width'], entry['height'], entry['rows'], entry['frames_per_row'], entry['frame_width'], entry['frame_height']) == (448, 336, 3, 4, 112, 112)
    assert entry['row_directions'] == ['closed', 'ajar', 'open']
frames = [v for v in walk(example) if 'spriteSourceSize' in v]
assert len(frames) == 24
for frame in frames:
    assert not frame['rotated'] and not frame['trimmed']
    assert frame['frame']['w'] == frame['frame']['h'] == 112
    assert frame['frame']['x'] in [0, 112, 224, 336] and frame['frame']['y'] in [0, 112, 224]
for path in HERE.glob('*.md'):
    for target in re.findall(r'\]\(([^)]+)\)', path.read_text()):
        assert not target.startswith(('http:', 'https:')), 'No live external links expected'
        assert (path.parent / target.split('#')[0]).resolve().exists(), (path, target)
for path in HERE.glob('*.json'):
    load(path)
print(f'PASS: 16 lines / 46 species, 30 partners, 14 home zones, 7 camps; {len(all_zones)} registered zones accounted for')
print(f'PASS: {len(inventory["evidence"])} source/evidence hashes, {len(checksums)} reference hashes, PNG dimensions, 24 example atlas frames, JSON, identifiers, counts and local links')

drift = list(drift_by_path.values())
report = dict(historical_baseline_verified=True, baseline_commit=inventory['baseline_commit'],
              shared_root_source_commit=shared['commit'], evidence_count=len(inventory['evidence']),
              current_app_root=str(args.current_app_root.resolve()), current_drift=drift,
              strict_current=args.strict_current, current_evidence_matches_baseline=not drift,
              observed_paths=len(observed), additional_baseline_paths=[p for p in observed if p not in {e['path'] for e in inventory['evidence']}],
              downstream_source_authorization='Requires strict current revalidation and reviewed source/art prerequisites; historical verification grants none')
if args.report:
    args.report.write_text(json.dumps(report, indent=2) + '\n')
if drift:
    print(f'CURRENT DRIFT: {len(drift)} evidence paths differ; historical inventory PASS does not authorize downstream source work')
    for item in drift:
        print(f"  {item['path']}: {item['historical_sha256']} -> {item['current_sha256'] or 'MISSING'}")
else:
    print('CURRENT: all evidence bytes match the historical baseline')
if args.strict_current and drift:
    raise SystemExit('FAIL: strict current revalidation requires explicit drift review/rebaselining; historical hashes were not refreshed')
