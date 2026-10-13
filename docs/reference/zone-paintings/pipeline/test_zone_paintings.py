"""zone_paintings.py against a synthetic inbox of the real shape.

    python3 -m unittest discover -s docs/reference/zone-paintings/pipeline -p 'test_*.py'

70 entries like the album: 58 friend areas, the section header at index 58,
then the 11 boss arenas. The pictures are tiny but carry every case the
real files can: 1/2/4-bit palettes with tRNS, Adam7, black letterboxing, a
dark UI band, two encodings of one scene, and one capture identical to a
district painting.
"""
import hashlib
import json
import os
import struct
import tempfile
import unittest
import zlib

import pngio
import zone_paintings as zp


def _chunk(t, body):
    return struct.pack('>I', len(body)) + t + body + struct.pack('>I', zlib.crc32(t + body) & 0xFFFFFFFF)


def palette_png(rows, palette, depth, trns=None):
    """Encode index rows as a `depth`-bit palette PNG, filter 0 (the decoder's other filters are
    covered by `pngio.encode` round trips)."""
    h, w = len(rows), len(rows[0])
    raw = bytearray()
    per = 8 // depth
    for row in rows:
        raw.append(0)
        for i in range(0, w, per):
            byte = 0
            for k, idx in enumerate(row[i:i + per]):
                byte |= idx << (8 - depth * (k + 1))
            raw.append(byte)
    out = pngio.SIGNATURE + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, depth, 3, 0, 0, 0))
    out += _chunk(b'PLTE', b''.join(bytes(c) for c in palette))
    if trns is not None:
        out += _chunk(b'tRNS', bytes(trns))
    return out + _chunk(b'IDAT', zlib.compress(bytes(raw))) + _chunk(b'IEND', b'')


def solid(w, h, rgba):
    return pngio.Image(w, h, bytearray(bytes(rgba) * (w * h)))


def scene(seed, w=12, h=8):
    """A non-uniform picture, different per seed."""
    px = bytearray()
    for y in range(h):
        for x in range(w):
            px += bytes(((x * 37 + seed * 11) % 200 + 40, (y * 53 + seed * 7) % 200 + 40, (seed * 29) % 256, 255))
    return pngio.Image(w, h, px)


def letterbox(img, top, bottom, left, right, colour=(0, 0, 0, 255)):
    w, h = img.width + left + right, img.height + top + bottom
    out = solid(w, h, colour)
    for y in range(img.height):
        d = ((y + top) * w + left) * 4
        out.rgba[d:d + img.width * 4] = img.row(y)
    return out


BOSSES = list(zp.BOSS_ARENAS)


class Inbox:
    def __init__(self, root):
        self.root = root
        self.entries = []

    def add(self, slug, name, group, blob):
        n = len(self.entries)
        file = f'{n:02d}-{slug}.png'
        with open(os.path.join(self.root, file), 'wb') as f:
            f.write(blob)
        self.entries.append({'imgur': f'img{n:03d}', 'group': group, 'name': name, 'slug': slug, 'size': len(blob)})

    def save(self):
        with open(os.path.join(self.root, 'catalogue.json'), 'w') as f:
            json.dump(self.entries, f)


def make_inbox(root, district_dir):
    inbox = Inbox(root)
    for i in range(58):
        img = scene(i)
        if i == 1:  # 4-bit palette with a clear index
            rows = [[(x + y) % 5 for x in range(10)] for y in range(6)]
            pal = [(0, 0, 0), (200, 10, 10), (10, 200, 10), (10, 10, 200), (250, 250, 0)]
            blob = palette_png(rows, pal, 4, trns=[0])
        elif i == 2:  # 1-bit palette
            blob = palette_png([[(x ^ y) & 1 for x in range(9)] for y in range(5)], [(9, 9, 9), (240, 240, 240)], 1)
        elif i == 3:  # black letterbox on every side, 2-bit palette inside would be overkill: RGBA
            blob = pngio.encode(letterbox(img, 2, 3, 1, 4))
        elif i == 4:  # same scene as 0, letterboxed: identical pixels once trimmed
            blob = pngio.encode(letterbox(scene(0), 1, 1, 0, 0))
        elif i == 5:  # identical to the district `forest` painting
            blob = pngio.encode(scene(500))
        elif i == 6:  # a dark UI band at the bottom with "text" in it — not uniform, not auto-trimmed
            band = letterbox(img, 0, 5, 0, 0, (8, 8, 16, 255))
            band.rgba[((band.height - 3) * band.width + 2) * 4:((band.height - 3) * band.width + 3) * 4] = b'\xff\xff\xff\xff'
            blob = pngio.encode(band)
        elif i == 7:  # the reviewed crop
            blob = pngio.encode(scene(7, 20, 10))
        elif i == 8:  # a black band too big to be a letterbox: scenery, left alone
            blob = pngio.encode(letterbox(img, 0, 0, 0, 30))
        else:
            blob = pngio.encode(img)
        inbox.add(f'area-{i}', f'Area {i}', ['Plains', 'Caves', 'Sky'][i % 3], blob)
    inbox.add('unique-areas', 'Unique Areas', 'Header', pngio.encode(solid(6, 2, (255, 255, 255, 255))))
    for j, name in enumerate(BOSSES):
        inbox.add(name.lower().replace('. ', '-').replace(' ', '-'), name, 'Unique', pngio.encode(scene(100 + j)))
    inbox.save()
    for k, name in enumerate(zp.DISTRICT_PAINTINGS):
        pngio.write(os.path.join(district_dir, f'{name}.png'), scene(500 if name == 'forest' else 600 + k, 30, 20))
    # forest must be the 12×8 seed-500 picture the inbox's entry 5 carries
    pngio.write(os.path.join(district_dir, 'forest.png'), scene(500))


class PngIoTest(unittest.TestCase):
    def test_low_bit_palettes_and_trns(self):
        rows = [[(x + y) % 4 for x in range(7)] for y in range(3)]
        pal = [(1, 2, 3), (10, 20, 30), (100, 110, 120), (250, 240, 230)]
        for depth in (2, 4, 8):
            img = pngio.decode(palette_png(rows, pal, depth, trns=[0, 128]))
            self.assertEqual((img.width, img.height, img.source_mode), (7, 3, f'P{depth}'))
            self.assertEqual(img.pixel(0, 0), (1, 2, 3, 0))
            self.assertEqual(img.pixel(1, 0), (10, 20, 30, 128))
            self.assertEqual(img.pixel(2, 0), (100, 110, 120, 255))

    def test_encode_round_trips_and_is_deterministic(self):
        img = scene(3, 17, 9)
        a, b = pngio.encode(img), pngio.encode(scene(3, 17, 9))
        self.assertEqual(a, b)
        self.assertEqual(bytes(pngio.decode(a).rgba), bytes(img.rgba))

    def test_rejects_16_bit_and_bad_crc(self):
        ihdr = _chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 16, 6, 0, 0, 0))
        with self.assertRaisesRegex(pngio.PngError, '16-bit'):
            pngio.decode(pngio.SIGNATURE + ihdr + _chunk(b'IEND', b''))
        blob = bytearray(pngio.encode(scene(1)))
        blob[20] ^= 1
        with self.assertRaisesRegex(pngio.PngError, 'CRC'):
            pngio.decode(bytes(blob))


class EdgeTest(unittest.TestCase):
    def test_trims_flat_letterbox_only(self):
        box, notes = zp.letterbox_box(letterbox(scene(1), 2, 3, 1, 4))
        self.assertEqual(box, (1, 2, 13, 10))
        self.assertEqual(len(notes), 4)

    def test_clear_border_counts_as_letterbox(self):
        box, _ = zp.letterbox_box(letterbox(scene(1), 1, 0, 0, 0, (0, 0, 0, 0)))
        self.assertEqual(box, (0, 1, 12, 9))

    def test_never_crops_a_big_black_area(self):
        box, notes = zp.letterbox_box(letterbox(scene(1), 0, 0, 0, 30))
        self.assertEqual(box, (0, 0, 42, 8))
        self.assertTrue(any(n.startswith('REVIEW: right') for n in notes))

    def test_dark_non_uniform_band_is_flagged_not_cropped(self):
        img = letterbox(scene(1), 0, 5, 0, 0, (8, 8, 16, 255))
        img.rgba[(10 * img.width + 2) * 4:(10 * img.width + 3) * 4] = b'\xff\xff\xff\xff'
        box, _ = zp.letterbox_box(img)
        self.assertEqual(box[3], 11, 'only the uniform rows below the text row are peeled')
        self.assertTrue(any('dark band at the bottom' in n for n in zp.dark_bands(img)))


class BuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        self = cls
        self.tmp = tempfile.TemporaryDirectory()
        root = self.tmp.name
        self.inbox = os.path.join(root, 'inbox')
        self.districts = os.path.join(root, 'district')
        self.staging = os.path.join(root, 'pipeline', 'staging')
        for d in (self.inbox, self.districts):
            os.makedirs(d)
        make_inbox(self.inbox, self.districts)
        self.crops = os.path.join(root, 'crops.json')
        with open(self.crops, 'w') as f:
            json.dump({'_comment': 'x', 'area-7': {'x': 2, 'y': 1, 'w': 16, 'h': 8, 'why': 'test'}}, f)
        self.log = []
        self.manifest = zp.build(self.inbox, self.staging, district_dir=self.districts,
                                 crops_path=self.crops, log=self.log.append)
        self.by_slug = {z['slug']: z for z in self.manifest['zones']}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_counts_and_kinds(self):
        self.assertEqual(self.manifest['count'], 69)
        self.assertNotIn('unique-areas', self.by_slug)
        kinds = [z['kind'] for z in self.manifest['zones']]
        self.assertEqual(kinds.count('friend-area'), 58)
        self.assertEqual(kinds.count('boss-arena'), 11)
        self.assertEqual(self.by_slug['mt-blaze']['kind'], 'boss-arena')
        self.assertEqual(self.by_slug['mt-blaze']['source'], f'img{59 + BOSSES.index("Mt. Blaze"):03d}')

    def test_manifest_on_disk_matches_and_every_key_resolves(self):
        with open(os.path.join(self.staging, 'feature/zone/manifest.json')) as f:
            self.assertEqual(json.load(f), self.manifest)
        staged = sorted(os.listdir(os.path.join(self.staging, 'feature/zone')))
        # 69 zones − 1 duplicate − 1 district reuse, + the manifest
        self.assertEqual(len(staged), 68)
        for z in self.manifest['zones']:
            if z['image'].startswith('feature/zone/'):
                with open(os.path.join(self.staging, z['image']), 'rb') as f:
                    blob = f.read()
                self.assertEqual(hashlib.sha256(blob).hexdigest(), z['sha256'])
                img = pngio.decode(blob)
                self.assertEqual((img.width, img.height, img.source_mode), (z['width'], z['height'], 'RGBA8'))

    def test_palette_source_becomes_rgba_with_its_alpha(self):
        img = pngio.read(os.path.join(self.staging, 'feature/zone/area-1.png'))
        self.assertEqual(img.pixel(0, 0), (0, 0, 0, 0))
        self.assertEqual(img.pixel(1, 0), (200, 10, 10, 255))

    def test_letterbox_trimmed_and_duplicate_folded(self):
        self.assertEqual((self.by_slug['area-3']['width'], self.by_slug['area-3']['height']), (12, 8))
        dup = self.by_slug['area-4']
        self.assertEqual(dup['duplicate_of'], 'area-0')
        self.assertEqual(dup['image'], 'feature/zone/area-0.png')
        self.assertEqual(dup['sha256'], self.by_slug['area-0']['sha256'])
        self.assertFalse(os.path.exists(os.path.join(self.staging, 'feature/zone/area-4.png')))

    def test_district_match_reuses_the_live_key(self):
        z = self.by_slug['area-5']
        self.assertEqual((z['image'], z['reuses']), ('feature/district/forest.png', 'feature/district/forest.png'))
        with open(os.path.join(self.districts, 'forest.png'), 'rb') as f:
            self.assertEqual(z['sha256'], hashlib.sha256(f.read()).hexdigest())
        self.assertFalse(os.path.exists(os.path.join(self.staging, 'feature/zone/area-5.png')))

    def test_reviewed_crop_wins_and_scenery_is_kept(self):
        self.assertEqual((self.by_slug['area-7']['width'], self.by_slug['area-7']['height']), (16, 8))
        self.assertEqual(self.by_slug['area-8']['width'], 42)

    def test_report_and_contact_sheet_land_outside_staging(self):
        root = os.path.dirname(self.staging)
        with open(os.path.join(root, 'reports', 'zone-paintings.json')) as f:
            report = json.load(f)
        self.assertEqual(report['dropped']['slug'], 'unique-areas')
        notes = {e['slug']: e['notes'] for e in report['entries']}
        self.assertTrue(any('dark band' in n for n in notes['area-6']))
        sheet = pngio.read(os.path.join(root, 'sheets', 'zone-paintings.png'))
        self.assertEqual(sheet.width, zp.SHEET_COLS * (zp.THUMB_W + zp.PAD * 2))
        with open(os.path.join(root, 'sheets', 'zone-paintings.html')) as f:
            page = f.read()
        self.assertEqual(page.count('<figure'), 69)
        self.assertIn('../staging/feature/zone/area-0.png', page)

    def test_rerun_is_byte_identical(self):
        before = {}
        zdir = os.path.join(self.staging, 'feature/zone')
        for n in os.listdir(zdir):
            with open(os.path.join(zdir, n), 'rb') as f:
                before[n] = f.read()
        zp.build(self.inbox, self.staging, district_dir=self.districts, crops_path=self.crops, log=lambda _: None)
        for n, blob in before.items():
            with open(os.path.join(zdir, n), 'rb') as f:
                self.assertEqual(f.read(), blob, n)


class CatalogueGuardTest(unittest.TestCase):
    def entries(self, names):
        return [{'pos': i, 'index': i, 'file': f'{i:02d}-x.png', 'slug': f's{i}', 'name': n,
                 'group': 'G', 'source': None, 'kind': None, 'file_number': i} for i, n in enumerate(names)]

    def test_header_off_by_one_onto_a_boss_fails(self):
        names = [f'Area {i}' for i in range(57)] + ['Header'] + BOSSES[:1] + ['Area 57'] + BOSSES[1:]
        with self.assertRaisesRegex(zp.CatalogueError, 'off by one'):
            zp.classify(self.entries(names))

    def test_boss_count_is_pinned(self):
        names = [f'Area {i}' for i in range(58)] + ['Header'] + BOSSES[:10] + ['Mt. Somewhere']
        with self.assertRaisesRegex(zp.CatalogueError, "'boss-arena': 10"):
            zp.classify(self.entries(names))


if __name__ == '__main__':
    unittest.main()
