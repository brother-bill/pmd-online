"""Tests for tile_concepts.py's `ship` and `hall`:
`${PYTHON:-python3} -m unittest scripts/guild-entrance/tile_concepts_test.py` (from apps/pmd-online).

A tiny synthetic v5 export and sources, built in a temporary folder: a grass painting the size
of the square, the lamp the banner is made from, three plants (one in the hole, one under the
banner, one far off) and two colliders. Then the constants the art and the code share, read out
of `square-guild-stairs.ts`, so the two cannot drift apart. For `hall`, a synthetic hall painting
(the hall's dark, a brick back wall in the hall's own colors, a two-tone ladder at the real
ladder's place) and the foot's numbers read out of `guild-hall-stair-foot.ts`.
"""

import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import square_v5_atlas as atlas  # noqa: E402
import tile_concepts as tc  # noqa: E402

STAIRS_TS = os.path.join(HERE, '..', '..', 'src', 'app', 'features', 'town', 'scenes', 'hub-world', 'square-guild-stairs.ts')
FOOT_TS = os.path.join(HERE, '..', '..', 'src', 'app', 'features', 'town', 'scenes', 'district', 'guild-hall-stair-foot.ts')
LADDER = [(0xff, 0xe7, 0x2f), (0x7f, 0x5f, 0x27)]
#: The synthetic lamp: its sheet's top-left, and its collider 4 px right and 45 down of it.
LAMP_AT = (100, 60)
LAMP_COLLIDER = [104, 105, 16, 8]
FAR_COLLIDER = [10, 10, 8, 8]


def pattern(w: int, h: int, colors) -> Image.Image:
    """A deterministic patch of `colors` (diagonal stripes), opaque."""
    a = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        for x in range(w):
            a[y, x] = (*colors[(x + 2 * y) % len(colors)], 255)
    return Image.fromarray(a)


def make_inputs(root: str) -> tuple[str, str]:
    v5, src = os.path.join(root, 'v5'), os.path.join(root, 'sources')
    for d in ('objects', 'plants', 'windows'):
        os.makedirs(os.path.join(v5, d))
    os.makedirs(src)
    base = Image.new('RGBA', (944, 560), tc.GRASS)
    base.paste(pattern(16, 30, [(0xc0, 0x40, 0x40), (0xe8, 0xd0, 0x88)]), (624, 478))   # Xatu's carpet
    base.save(os.path.join(v5, 'base.png'))
    pattern(23, 50, [(0x68, 0x58, 0x40), (0xf8, 0xf8, 0xa8), (0x48, 0x38, 0x30)]).save(os.path.join(v5, tc.LAMP_SHEET))
    Image.new('RGBA', (6, 6), (0x60, 0xc0, 0x40, 255)).save(os.path.join(v5, 'plants', 'tuft.png'))
    contract = {
        'size': [944, 560],
        'layers': {'base': 'base.png'},
        'colliders': [FAR_COLLIDER, LAMP_COLLIDER],
        'stations': {},
        'objects': [{'id': 'lamp-w-hedge-s-208-393', 'kind': 'lamp', 'sheet': tc.LAMP_SHEET,
                     'x': LAMP_AT[0], 'y': LAMP_AT[1], 'footY': LAMP_AT[1] + 49}],
        'windows': [],
        'plants': [
            {'id': 'in-hole', 'kind': 'tuft', 'sheet': 'plants/tuft.png', 'x': 850, 'y': 470, 'pivot': [3, 5], 'seed': 1},
            {'id': 'under-banner', 'kind': 'tuft', 'sheet': 'plants/tuft.png', 'x': 920, 'y': 420, 'pivot': [3, 5], 'seed': 2},
            {'id': 'far-off', 'kind': 'tuft', 'sheet': 'plants/tuft.png', 'x': 100, 'y': 300, 'pivot': [3, 5], 'seed': 3},
        ],
    }
    with open(os.path.join(v5, 'square-v5.json'), 'w', encoding='utf-8') as f:
        json.dump(contract, f, indent=1)
    pattern(128, 160, [(0x70, 0x50, 0x30), (0xa0, 0x80, 0x50), (0xd0, 0xb0, 0x80), (0x40, 0x30, 0x20)]).save(os.path.join(src, 'CanyonCamp.png'))
    pattern(256, 320, [(0xf0, 0xe0, 0xb0), (0xa0, 0x90, 0x60), (0x50, 0x40, 0x30)]).save(os.path.join(src, 'p01p03a.png'))
    return v5, src


def read(path: str) -> bytes:
    with open(path, 'rb') as f:
        return f.read()


class Ship(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.v5, cls.src = make_inputs(cls.tmp)
        cls.out = os.path.join(cls.tmp, 'ship')
        cls.plan = tc.ship(cls.v5, cls.src, cls.out)
        with open(os.path.join(cls.out, 'square-v5.json'), encoding='utf-8') as f:
            cls.contract = json.load(f)
        with open(os.path.join(cls.out, 'publish.json'), encoding='utf-8') as f:
            cls.publish = json.load(f)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_it_writes_h2_only_and_its_painting_is_builds_h2(self):
        self.assertTrue(os.path.isfile(os.path.join(self.out, 'square-v5.json')))
        self.assertFalse(os.path.exists(os.path.join(self.out, 'H1')))
        self.assertFalse(os.path.exists(os.path.join(self.out, 'H2')))
        built = os.path.join(self.tmp, 'built')
        tc.concept_hole(self.v5, self.src, os.path.join(built, 'H1'), 'H1')
        tc.concept_hole(self.v5, self.src, os.path.join(built, 'H2'), 'H2')
        mine = np.array(Image.open(os.path.join(self.out, self.contract['layers']['base'])).convert('RGBA'))
        h2 = np.array(Image.open(os.path.join(built, 'H2', 'base.png')).convert('RGBA'))
        h1 = np.array(Image.open(os.path.join(built, 'H1', 'base.png')).convert('RGBA'))
        self.assertTrue((mine == h2).all())
        self.assertFalse((mine == h1).all())

    def test_the_banner_stands_at_908_400_on_foot_449(self):
        banners = [o for o in self.contract['objects'] if o['id'] == 'guild-portal-banner']
        self.assertEqual(len(banners), 1)
        self.assertEqual({k: banners[0][k] for k in ('x', 'y', 'footY', 'sheet')},
                         {'x': 908, 'y': 400, 'footY': 449, 'sheet': 'objects/guild-portal-banner.png'})
        with Image.open(os.path.join(self.out, banners[0]['sheet'])) as sheet:
            self.assertEqual(sheet.size, (27, 50))

    def test_the_painting_has_a_hashed_key_and_the_old_base_is_untouched(self):
        key = self.contract['layers']['base']
        m = re.fullmatch(r'base-([0-9a-f]{8})\.png', key)
        self.assertIsNotNone(m, key)
        self.assertTrue(os.path.isfile(os.path.join(self.out, key)))
        self.assertEqual(atlas.fnv1a32(read(os.path.join(self.out, key))), m.group(1))
        self.assertEqual(read(os.path.join(self.out, 'base.png')), read(os.path.join(self.v5, 'base.png')))
        with open(os.path.join(self.v5, 'square-v5.json'), encoding='utf-8') as f:
            self.assertEqual(json.load(f)['layers']['base'], 'base.png')

    def test_the_post_gets_its_source_lamps_collider_moved_with_it(self):
        dx, dy = LAMP_COLLIDER[0] - LAMP_AT[0], LAMP_COLLIDER[1] - LAMP_AT[1]
        self.assertEqual(self.contract['colliders'], [FAR_COLLIDER, LAMP_COLLIDER, [908 + dx, 400 + dy, 16, 8]])
        self.assertEqual(self.publish['collider_added'], [912, 445, 16, 8])

    def test_the_atlas_is_cut_from_the_shipped_contract(self):
        with open(os.path.join(self.out, 'atlas', 'square-v5-atlas.json'), encoding='utf-8') as f:
            index = json.load(f)
        self.assertEqual(index['meta']['contract'], atlas.contract_fingerprint(read(os.path.join(self.out, 'square-v5.json'))))
        self.assertIn('objects/guild-portal-banner.png', index['frames'])
        self.assertEqual(self.publish['contract_fnv'], index['meta']['contract'])

    def test_publish_lists_the_keys_their_order_and_the_plants(self):
        p = self.publish
        index_png = [k for k in os.listdir(os.path.join(self.out, 'atlas')) if k.endswith('.png')]
        self.assertEqual(len(index_png), 1)
        new = ['objects/guild-portal-banner.png', self.contract['layers']['base'], f'atlas/{index_png[0]}']
        self.assertEqual(p['new'], new)
        self.assertEqual(p['replaced'], ['square-v5.json', 'atlas/square-v5-atlas.json'])
        self.assertEqual(p['upload'], [
            *({'put': k, 'why': 'new key'} for k in new),
            {'put': 'square-v5.json', 'why': 'replaces the live contract; it names the new painting'},
            {'put': 'atlas/square-v5-atlas.json', 'why': 'replaces the live atlas index; it names the new atlas png'},
            {'purge': 'https://assets.tahatime.com/feature/hub-world/square-v5/square-v5.json'},
            {'purge': 'https://assets.tahatime.com/feature/hub-world/square-v5/atlas/square-v5-atlas.json'},
        ])
        self.assertEqual(p['removed_plants'], {'hole': ['in-hole'], 'banner': ['under-banner']})
        self.assertEqual([q['id'] for q in self.contract['plants']], ['far-off'])

    def test_publish_hashes_every_input_and_output(self):
        p = self.publish
        self.assertEqual(p['inputs']['sources/CanyonCamp.png'], hashlib.sha256(read(os.path.join(self.src, 'CanyonCamp.png'))).hexdigest())
        self.assertEqual(p['inputs']['v5/square-v5.json'], hashlib.sha256(read(os.path.join(self.v5, 'square-v5.json'))).hexdigest())
        on_disk = {os.path.relpath(os.path.join(r, f), self.out).replace(os.sep, '/')
                   for r, _, fs in os.walk(self.out) for f in fs} - {'publish.json'}
        self.assertEqual(set(p['outputs']), on_disk)
        for key, digest in p['outputs'].items():
            self.assertEqual(hashlib.sha256(read(os.path.join(self.out, key))).hexdigest(), digest, key)

    def test_it_refuses_an_export_that_already_carries_the_banner(self):
        with self.assertRaises(ValueError):
            tc.ship(self.out, self.src, os.path.join(self.tmp, 'again'))


class SharedWithTheCode(unittest.TestCase):
    """The art and `square-guild-stairs.ts` place the same stairwell."""

    @classmethod
    def setUpClass(cls):
        with open(STAIRS_TS, encoding='utf-8') as f:
            cls.ts = f.read()

    def const(self, name: str) -> dict:
        m = re.search(r'export const ' + name + r'\s*:\s*\w+\s*=\s*\{([^}]*)\}', self.ts)
        self.assertIsNotNone(m, f'{name} not found in square-guild-stairs.ts')
        return {k: int(v) for k, v in re.findall(r'(\w+)\s*:\s*(-?\d+)', m.group(1))}

    def test_the_hole(self):
        h = tc.HOLE
        self.assertEqual(self.const('SQUARE_V5_GUILD_HOLE'), {'x': h['x0'], 'y': h['y0'], 'w': h['x1'] - h['x0'], 'h': h['y1'] - h['y0']})

    def test_the_banner(self):
        self.assertEqual(self.const('SQUARE_V5_GUILD_BANNER'),
                         {'x': tc.BANNER_AT[0], 'y': tc.BANNER_AT[1], 'footY': tc.BANNER_AT[1] + tc.BANNER_SIZE[1] - 1})
        self.assertIn(f"id: '{tc.BANNER_ID}'", self.ts)

    def test_the_first_step(self):
        x, y, w, h = tc.step_rect(0)
        self.assertEqual(self.const('SQUARE_V5_GUILD_STEP'), {'x': x, 'y': y, 'w': w, 'h': h})


def make_hall(root: str) -> str:
    """A 696x456 hall: the dark, a back wall from y 72 striped in every one of `HALL_COLORS`, and
    the ladder (x 319 to 342, y 32 to 175) in two bamboo tones over both."""
    walls = sorted({tc.rgb(h) for h in tc.HALL_COLORS.values()} | {(0xc7, 0x77, 0x2f), (0x67, 0x47, 0x2f)})
    a = np.zeros((456, 696, 4), np.uint8)
    a[...] = (*tc.rgb(tc.HALL_VOID), 255)
    a[72:] = np.array(pattern(696, 456 - 72, walls))
    a[32:176, 319:343] = np.array(pattern(24, 144, LADDER))
    path = os.path.join(root, 'hall.png')
    Image.fromarray(a).save(path)
    return path


class Hall(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        _, cls.src = make_inputs(cls.tmp)
        cls.hall = make_hall(cls.tmp)
        cls.out = os.path.join(cls.tmp, 'hall')
        cls.plan = tc.ship_hall(cls.hall, cls.src, cls.out)
        cls.sheet = np.array(Image.open(os.path.join(cls.out, tc.HALL_FOOT_KEY)).convert('RGBA'))
        cls.painting = np.array(Image.open(cls.hall).convert('RGBA'))
        x, y = cls.plan['at']
        h, w = cls.sheet.shape[:2]
        cls.laid = cls.painting.copy()
        region = cls.laid[y:y + h, x:x + w]
        opaque = cls.sheet[..., 3] == 255
        region[opaque] = cls.sheet[opaque]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_the_ladder_is_gone(self):
        lx0, lx1 = tc.HALL_FOOT['ladder']
        box = self.laid[32:176, lx0:lx1, :3].reshape(-1, 3)
        self.assertFalse(any(tuple(p) in LADDER for p in box))
        self.assertEqual(tc.hall_audit(self.hall, Image.fromarray(self.sheet), self.plan['at']), [])

    def test_over_the_roof_it_is_the_dark_again(self):
        lx0, lx1 = tc.HALL_FOOT['ladder']
        self.assertTrue((self.laid[32:72, lx0:lx1, :3] == tc.rgb(tc.HALL_VOID)).all())

    def test_every_pixel_is_opaque_or_clear_and_the_paintings_own(self):
        self.assertTrue(set(np.unique(self.sheet[..., 3])) <= {0, 255})
        own = set(map(tuple, self.painting[..., :3].reshape(-1, 3)))
        laid = {tuple(p[:3]) for p in self.sheet.reshape(-1, 4) if p[3]}
        self.assertTrue(laid <= own, laid - own)

    def test_it_stays_in_the_alcove_beside_the_ladder(self):
        x, y = self.plan['at']
        ys, xs = np.nonzero(self.sheet[..., 3])
        self.assertGreaterEqual(xs.min() + x, 316)
        self.assertLessEqual(xs.max() + x, 345)
        self.assertLessEqual(ys.max() + y, tc.HALL_FOOT['floor'] - 1)

    def test_the_steps_rise_into_the_mouth_over_the_ladder(self):
        lx0, lx1 = tc.HALL_FOOT['ladder']
        mx, my, mw, mh = self.plan['mouth']
        self.assertLessEqual(mx, lx0)
        self.assertGreaterEqual(mx + mw, lx1)
        self.assertEqual(my + mh, self.plan['steps'][-1][1])
        self.assertEqual([s[3] for s in self.plan['steps']], [8] * len(tc.HALL_FOOT['widths']))
        self.assertEqual(self.plan['steps'][0][1] + 8, tc.HALL_FOOT['floor'])

    def test_it_is_the_same_sheet_every_run(self):
        again = os.path.join(self.tmp, 'again')
        tc.ship_hall(self.hall, self.src, again)
        self.assertEqual(read(os.path.join(again, tc.HALL_FOOT_KEY)), read(os.path.join(self.out, tc.HALL_FOOT_KEY)))

    def test_publish_names_the_key_and_hashes_it(self):
        with open(os.path.join(self.out, 'publish.json'), encoding='utf-8') as f:
            p = json.load(f)
        self.assertEqual(p['new'], [tc.HALL_FOOT_KEY])
        self.assertEqual(p['sha256'][tc.HALL_FOOT_KEY], hashlib.sha256(read(os.path.join(self.out, tc.HALL_FOOT_KEY))).hexdigest())
        self.assertEqual(p['pixels_sha256'], hashlib.sha256(self.sheet.tobytes()).hexdigest())
        self.assertEqual(p['inputs']['hall'], hashlib.sha256(read(self.hall)).hexdigest())

    def test_it_refuses_another_painting(self):
        other = os.path.join(self.tmp, 'other.png')
        Image.new('RGBA', (100, 100)).save(other)
        with self.assertRaises(ValueError):
            tc.hall_foot(other, self.src)


class HallSharedWithTheCode(unittest.TestCase):
    """The art and `guild-hall-stair-foot.ts` place the same sheet over the same ladder."""

    @classmethod
    def setUpClass(cls):
        with open(FOOT_TS, encoding='utf-8') as f:
            cls.ts = f.read()

    def block(self, name: str) -> str:
        m = re.search(r'export const ' + name + r'\s*:\s*\w+\s*=\s*\{(.*?)\n\};', self.ts, re.S)
        self.assertIsNotNone(m, f'{name} not found in guild-hall-stair-foot.ts')
        return m.group(1)

    def test_the_sheet(self):
        b = self.block('GUILD_HALL_STAIR_FOOT')
        f = tc.HALL_FOOT
        self.assertIn(f"file: '{tc.HALL_FOOT_KEY}'", b)
        nums = {k: int(v) for k, v in re.findall(r'\b(x|y|w|h)\s*:\s*(\d+)', b)}
        self.assertEqual(nums, {'x': f['x0'], 'y': f['y0'], 'w': f['x1'] - f['x0'], 'h': f['y1'] - f['y0']})

    def test_the_ladder(self):
        m = re.search(r'export const GUILD_HALL_LADDER: MapRect = \{([^}]*)\}', self.ts)
        self.assertIsNotNone(m)
        nums = {k: int(v) for k, v in re.findall(r'(\w+)\s*:\s*(\d+)', m.group(1))}
        lx0, lx1 = tc.HALL_FOOT['ladder']
        self.assertEqual(nums, {'x': lx0, 'y': 32, 'w': lx1 - lx0, 'h': tc.HALL_FOOT['floor'] - 32})


if __name__ == '__main__':
    unittest.main()
