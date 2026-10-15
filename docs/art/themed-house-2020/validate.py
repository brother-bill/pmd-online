"""Read-only documentation checks. Run from any directory; no game/test boot."""
import hashlib
import json
import re
import struct
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
load = lambda path: json.loads(path.read_text())
text = lambda path: (ROOT / path).read_text()
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
inventory = load(HERE / 'compatibility.json')
drift = {item['path']: item for item in inventory['source_drift']}
assert len(drift) == len(inventory['source_drift']), 'Duplicate source drift'
observed_drift = set()
for item in inventory['evidence']:
    actual = sha(ROOT / item['path'])
    if actual != item['sha256']:
        reviewed = drift.get(item['path'])
        assert reviewed is not None, f"Unreviewed current-source drift: {item['path']}"
        assert reviewed['baseline_sha256'] == item['sha256'], item['path']
        assert reviewed['current_sha256'] == actual, item['path']
        assert isinstance(reviewed['reason'], str) and reviewed['reason'].strip(), item['path']
        observed_drift.add(item['path'])
assert observed_drift == set(drift), 'Unknown or stale source-drift record'
assert inventory['baseline_commit'] == inventory['dispatch_head']
# Historical hashes remain pinned to their original PMD commit. Reviewed current
# changes above are separate evidence; never rewrite a baseline to hide drift.
for item in inventory['evidence']:
    if not item['path'].startswith('../'):
        committed = subprocess.check_output(['git', 'show', f"{inventory['baseline_commit']}:{item['path']}"], cwd=ROOT)
        assert hashlib.sha256(committed).hexdigest() == item['sha256'], item['path']
assert subprocess.check_output(['git', 'cat-file', '-t', inventory['baseline_commit']], cwd=ROOT, text=True).strip() == 'commit'
assert not any(inventory['authorization'].values())

starter = text('src/app/shared/config/starter-home.config.ts')
families = [(k, re.findall(r"'([^']+)'", v)) for k, v in re.findall(r'    (\w+): \[([^\]]+)\]', starter)]
assert [(s['theme'], s['species_line']) for s in inventory['starters']] == families
assert len(families) == 16
assert sum(len(f) for _, f in families) == 46
partners = re.findall(r"^    '([^']+)',", text('src/app/shared/config/partner-registry.ts'), re.M)
assert [p['species'] for p in inventory['partners']] == partners
assert len(set(partners)) == 30
spec_mapping = dict(re.findall(r"^            (\w+): '([^']+)',", text('src/app/shared/config/starter-home.config.spec.ts'), re.M))
friends = text('src/app/shared/config/friend-areas.config.ts')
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
all_zones = re.findall(r"slug: '([^']+)'", text('src/app/shared/config/zone-registry.generated.ts'))
assert inventory['other_registered_zones']['ids'] == [z for z in all_zones if z not in zones]
camps = re.findall(r"\| '([^']+)'", terrain.split('export type CampId =')[1].split(';')[0])
assert set(camps) == {c['id'] for c in inventory['legacy_camps']}
assert len(camps) == 7
for ground in inventory['home_zones'] + inventory['legacy_camps']:
    m = load(ROOT / ground['map'])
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
assert 'HomeStructureSchema = z.string().min(1).max(32)' in text('../../libs/pmd-contracts/src/home.ts')

manifest = {s['key']: s for s in load(ROOT / 'src/testing/fixtures/objects-manifest.json')['sheets']}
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
for entry in checksums:
    path = ref / entry['file']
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
