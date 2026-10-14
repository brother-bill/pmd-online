"""Focused pixel, timing, packing and dedupe checks (no network or uploads)."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from import_eos import decode, pack

ROOT = Path(__file__).resolve().parents[1]


class Conversion(unittest.TestCase):
    def test_pages_bound_native_frames_and_reconstruct_transparent_pixels(self):
        with tempfile.TemporaryDirectory() as tmp:
            frames = [Image.new('RGBA', (1024, 1024), (i, 7, 9, 0)) for i in range(17)]
            pages, locations = pack(frames, 'feature/zone/eos/test-gif-908', Path(tmp))
            self.assertEqual(len(pages), 2)
            for index, loc in enumerate(locations):
                with Image.open(Path(tmp) / pages[loc['page']]['image']) as sheet:
                    crop = sheet.crop((loc['x'], loc['y'], loc['x'] + 1024, loc['y'] + 1024))
                    self.assertEqual(crop.tobytes(), frames[index].tobytes())
            self.assertTrue(all(p['width'] <= 4096 and p['height'] <= 4096 for p in pages))

    def test_oversize_native_frame_is_rejected_without_resizing(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, 'texture bound'):
                pack([Image.new('RGBA', (4097, 1))], 'test', Path(tmp))

    def test_apng_default_poster_is_excluded_and_exact_delays_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'poster.png'
            poster = Image.new('RGBA', (2, 2), 'red')
            first, second = Image.new('RGBA', (2, 2), 'blue'), Image.new('RGBA', (2, 2), 'green')
            poster.save(path, save_all=True, default_image=True, append_images=[first, second], duration=[60, 130], loop=0)
            frames, delays, _, _, default = decode(path)
            self.assertTrue(default)
            self.assertEqual([f.tobytes() for f in frames], [first.tobytes(), second.tobytes()])
            self.assertEqual(delays, [60, 130])

    def test_dedupe_compares_every_frame_and_timing_not_title_or_first_frame(self):
        with tempfile.TemporaryDirectory() as tmp:
            first = Image.new('RGBA', (2, 2), 'red')
            last = Image.new('RGBA', (2, 2), 'blue')
            paths = [Path(tmp) / f'{i}.png' for i in range(4)]
            first.save(paths[0], save_all=True, append_images=[last], duration=[60, 130])
            first.save(paths[1], save_all=True, append_images=[last], duration=[60, 200])
            first.save(paths[2], save_all=True, append_images=[Image.new('RGBA', (2, 2), 'green')], duration=[60, 130])
            first.save(paths[3])
            self.assertEqual(len({decode(p)[3] for p in paths}), 4)

    def test_byte_different_encodings_of_identical_still_are_aliases(self):
        with tempfile.TemporaryDirectory() as tmp:
            first, second = Path(tmp) / 'one.png', Path(tmp) / 'two.png'
            image = Image.new('RGBA', (12, 12), (4, 5, 6, 0))
            image.save(first, compress_level=0)
            image.save(second, compress_level=9)
            self.assertNotEqual(first.read_bytes(), second.read_bytes())
            self.assertEqual(decode(first)[3], decode(second)[3])

    def test_staged_exports_against_independent_operator_frame_hashes(self):
        inventory = json.loads((ROOT / 'inventory.json').read_text())
        measured = {r['file']: r for r in json.loads((ROOT / 'operator-inventory.json').read_text())['records']}
        manifest = json.loads((ROOT / 'staging/feature/zone/manifest.json').read_text())
        rows = {r['slug']: r for r in manifest['zones'][69:]}
        self.assertEqual((inventory['raw'], inventory['uniqueExports'], inventory['animations']), (420, 383, 57))
        for record in inventory['records']:
            source = measured[record['filename']]
            self.assertEqual(record['sha256'], source['sha256'])
            self.assertEqual(record['framePixelSha256'], source['framePixelSha256'])
            self.assertEqual(record['durationsMs'], source['delays_ms'])
            row = rows[record['zoneSlug']]
            with Image.open(ROOT / 'staging' / row['image']) as still:
                self.assertEqual(hashlib.sha256(still.tobytes()).hexdigest(), source['framePixelSha256'][0])
            if 'frames' not in row:
                self.assertEqual(source['frames'], 1)
                continue
            frames = row['frames']
            self.assertEqual(frames['durationsMs'], source['delays_ms'])
            for index, loc in enumerate(frames['locations']):
                page = frames['pages'][loc['page']]
                with Image.open(ROOT / 'staging' / page['image']) as sheet:
                    self.assertLessEqual(max(sheet.size), 4096)
                    crop = sheet.crop((loc['x'], loc['y'], loc['x'] + frames['frameW'], loc['y'] + frames['frameH']))
                    self.assertEqual(hashlib.sha256(crop.tobytes()).hexdigest(), source['framePixelSha256'][index])
                atlas = json.loads((ROOT / 'staging' / page['atlas']).read_text())
                self.assertEqual(atlas['frames'][str(index)]['frame'], {
                    'x': loc['x'], 'y': loc['y'], 'w': frames['frameW'], 'h': frames['frameH']})


if __name__ == '__main__':
    unittest.main()
