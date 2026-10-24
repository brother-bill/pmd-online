"""Tests for square_v5_atlas.py: `${PYTHON:-python3} -m unittest scripts/square_v5_atlas_test.py`."""

import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PIL import Image  # noqa: E402

import square_v5_atlas as atlas  # noqa: E402


class Fingerprint(unittest.TestCase):
    def test_fnv1a32_known_vectors(self):
        # The published FNV-1a 32 vectors; `square-v5-atlas.spec.ts` pins the same three.
        self.assertEqual(atlas.fnv1a32(b''), '811c9dc5')
        self.assertEqual(atlas.fnv1a32(b'a'), 'e40c292c')
        self.assertEqual(atlas.fnv1a32(b'foobar'), 'bf9cf968')

    def test_contract_fingerprint_ignores_a_bom(self):
        self.assertEqual(atlas.contract_fingerprint(b'\xef\xbb\xbf{}'), atlas.fnv1a32(b'{}'))


class Packing(unittest.TestCase):
    def test_shelf_pack_never_overlaps_and_keeps_the_pad(self):
        items = [atlas.Placement(f's{i}', w, h) for i, (w, h) in enumerate([(30, 10), (5, 40), (60, 8), (20, 20), (90, 3)])]
        atlas.shelf_pack(items, 100, 2)
        for a in items:
            self.assertGreaterEqual(a.x, 2)
            self.assertLessEqual(a.x + a.w + 2, 100)
            for b in items:
                if a is b:
                    continue
                apart = (a.x + a.w + 2 <= b.x - 2 or b.x + b.w + 2 <= a.x - 2 or
                         a.y + a.h + 2 <= b.y - 2 or b.y + b.h + 2 <= a.y - 2)
                self.assertTrue(apart, f'{a.sheet} and {b.sheet} overlap')

    def test_pack_round_trips_every_sheet_and_extrudes_its_edges(self):
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(os.path.join(folder, 'objects'))
            os.makedirs(os.path.join(folder, 'plants'))
            house = Image.new('RGBA', (6, 4), (200, 10, 10, 255))
            house.putpixel((0, 0), (1, 2, 3, 255))
            house.save(os.path.join(folder, 'objects', 'house.png'))
            Image.new('RGBA', (3, 5), (0, 120, 0, 128)).save(os.path.join(folder, 'plants', 'tuft.png'))
            contract = {
                'objects': [{'id': 'house', 'sheet': 'objects/house.png'}],
                'windows': [],
                'plants': [{'id': 'tuft', 'sheet': 'plants/tuft.png'}, {'id': 'tuft-2', 'sheet': 'plants/tuft.png'}],
            }
            raw = json.dumps(contract).encode()
            with open(os.path.join(folder, 'square-v5.json'), 'wb') as f:
                f.write(raw)

            index = atlas.pack(folder)

            self.assertEqual(sorted(index['frames']), ['objects/house.png', 'plants/tuft.png'])
            self.assertEqual(index['meta']['contract'], atlas.fnv1a32(raw))
            image = Image.open(os.path.join(folder, 'atlas', index['meta']['image'])).convert('RGBA')
            frame = index['frames']['objects/house.png']['frame']
            x, y = frame['x'], frame['y']
            self.assertEqual(image.crop((x, y, x + 6, y + 4)).tobytes(), house.tobytes())
            # The corner pixel repeats into the padding, as clamp-to-edge would read it.
            self.assertEqual(image.getpixel((x - atlas.EXTRUDE, y - atlas.EXTRUDE)), (1, 2, 3, 255))
            with open(os.path.join(folder, 'atlas', atlas.INDEX), encoding='utf-8') as f:
                self.assertEqual(json.load(f), index)

    def test_a_sheet_the_contract_names_but_the_folder_lacks_refuses_to_pack(self):
        with tempfile.TemporaryDirectory() as folder:
            with open(os.path.join(folder, 'square-v5.json'), 'w', encoding='utf-8') as f:
                json.dump({'objects': [{'id': 'gone', 'sheet': 'objects/gone.png'}]}, f)
            with self.assertRaises(FileNotFoundError):
                atlas.pack(folder)


if __name__ == '__main__':
    unittest.main()
