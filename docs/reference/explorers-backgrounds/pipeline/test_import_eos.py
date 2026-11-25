"""Focused pixel, timing, packing and dedupe checks (no network or uploads)."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from import_eos import decode, pack, retain_classification

ROOT = Path(__file__).resolve().parents[1]


class ClassificationRetention(unittest.TestCase):
    def row(self):
        return {'slug': 'eos-beach-png-878', 'sourceGame': 'explorers', 'sourceId': 'BEACH',
                'source': 'BEACH', 'sourceAliases': [{'filename': '878/BEACH.png', 'sha256': 'b' * 64}],
                'image': 'feature/zone/eos/beach-png-878/frame0.png', 'sha256': 'a' * 64,
                'width': 256, 'height': 192, 'frames': {'durationsMs': [60, 130]},
                'name': 'BEACH', 'placeId': 'eos-beach', 'tags': []}

    def classified(self):
        return {**self.row(), 'name': 'Beach', 'nameKey': 'zone.eos.beach',
                'placeId': 'eos-beach-view', 'tags': ['beach', 'intro-candidate']}

    def test_preserves_reviewed_metadata_without_mutating_native_identity_or_aliases(self):
        row = self.row()
        before = json.loads(json.dumps(row))
        approved = self.classified()
        retain_classification([row], [approved])
        self.assertEqual({k: v for k, v in row.items() if k not in ('name', 'nameKey', 'placeId', 'tags')},
                         {k: v for k, v in before.items() if k not in ('name', 'nameKey', 'placeId', 'tags')})
        self.assertEqual(row['nameKey'], approved['nameKey'])
        self.assertEqual(row['tags'], ['beach', 'intro-candidate'])
        row['tags'].append('day')
        self.assertNotIn('day', approved['tags'])

    def test_refuses_inherited_labels_on_changed_native_art_timing_or_provenance(self):
        for changed in [{'sha256': 'c' * 64}, {'width': 512}, {'image': 'different.png'},
                        {'frames': {'durationsMs': [60, 200]}}, {'sourceAliases': []}]:
            with self.subTest(changed=changed):
                with self.assertRaisesRegex(ValueError, 'renewed native-source review'):
                    retain_classification([{**self.row(), **changed}], [self.classified()])
        with self.assertRaisesRegex(ValueError, 'renewed native-source review'):
            retain_classification([], [self.classified()])

    def test_untouched_unknown_exports_and_rescue_rows_do_not_create_classifications(self):
        row = self.row()
        retain_classification([row], [self.row(), {'slug': 'safari', 'sourceGame': 'rescue-team'}])
        self.assertNotIn('nameKey', row)
        self.assertEqual(row['tags'], [])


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

    @unittest.skipUnless((ROOT / 'operator-inventory.json').exists() and (ROOT / 'staging').is_dir(),
                         'the staged renders and inventories are not in the repository (epic 74); '
                         'run against an --output that holds them')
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
