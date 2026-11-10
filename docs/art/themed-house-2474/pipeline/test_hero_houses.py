"""hero_houses.py against sixteen synthetic designs of the real shape.

    python3 -m unittest discover -s docs/art/themed-house-2474/pipeline -p 'test_*.py'

Each design is 112x112 RGBA with an outline, a wall in a color the V2 day
sheet has, a roof in a color it does not, dark glass in a window and a door
leaf on the contact row, so every branch of the derivation runs.
"""
import json
import os
import tempfile
import unittest

import hero_houses as hh
import pngio

WALL = (244, 116, 20)      # a V2 day color: V2 maps it to (152, 84, 79)
ROOF = (10, 200, 250)      # not a V2 color: the fitted grade
OUTLINE = (7, 24, 0)
DOOR = (125, 71, 7)
GLASS_BOX = [26, 60, 36, 70]          # the dark pane
WINDOW_BOX = [24, 58, 38, 72]         # the mask's box: the pane with wall around it
DOOR_BOX = [48, 88, 64, 112]


def design(shift=0):
    rgba = bytearray(hh.CELL * hh.CELL * 4)

    def put(x, y, rgb):
        i = (y * hh.CELL + x) * 4
        rgba[i:i + 4] = bytes(rgb) + b'\xff'

    for y in range(20, 112):
        for x in range(20, 92):
            edge = x in (20, 91) or y == 20
            put(x, y, OUTLINE if edge else (ROOF if y < 40 else WALL))
    for y in range(GLASS_BOX[1], GLASS_BOX[3]):
        for x in range(GLASS_BOX[0], GLASS_BOX[2]):
            put(x, y, OUTLINE)
    for y in range(DOOR_BOX[1], DOOR_BOX[3]):
        for x in range(DOOR_BOX[0], DOOR_BOX[2]):
            put(x, y, (DOOR[0], DOOR[1] + (x - DOOR_BOX[0]) * 4 % 40, DOOR[2] + shift))
    return pngio.Image(hh.CELL, hh.CELL, rgba)


class HeroHouses(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.src = os.path.join(self.tmp.name, 'inbox')
        self.out = os.path.join(self.tmp.name, 'out')
        os.makedirs(self.src)
        for i, theme in enumerate(hh.THEMES):
            pngio.write(os.path.join(self.src, f'{theme}-fixed.png'), design(i))
        self.masks = os.path.join(self.tmp.name, 'masks.json')
        json.dump({theme: {'door': DOOR_BOX, 'hinge': 'left', 'glass': [WINDOW_BOX]} for theme in hh.THEMES},
                  open(self.masks, 'w'))

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, **kw):
        return hh.build(self.src, out_root=self.out, masks_path=self.masks, **kw)

    def sheet(self, theme, suffix):
        return pngio.read(os.path.join(self.out, 'staging', 'objects', f'{hh.sheet_key(theme, suffix)}.png'))

    def test_atlas_is_byte_identical_to_the_accepted_v2_atlas(self):
        for suffix in ('None', 'Night'):
            key = f'House_Normal_V2.{suffix}'
            committed = open(os.path.join(hh.V2_DIR, f'{key}.json'), 'rb').read()
            self.assertEqual(hh.atlas(key), committed)

    def test_learns_v2s_exact_map_and_glass_ramp(self):
        night = hh.learn_night(pngio.read(hh.V2_DAY), pngio.read(hh.V2_NIGHT))
        self.assertEqual(len(night['pairs']), 25)
        self.assertEqual(night['pairs'][WALL], (152, 84, 79))
        self.assertEqual(night['glass'], ((255, 212, 123), (252, 208, 121), (248, 204, 118), (245, 200, 116)))

    def test_stages_every_sheet_atlas_and_entry_on_the_accepted_grid(self):
        record = self.build(review=False)
        staged = sorted(os.listdir(os.path.join(self.out, 'staging', 'objects')))
        self.assertEqual(len(staged), 16 * 4 + 1)
        self.assertEqual(len(record['cdnKeys']), 64)
        v2 = json.load(open(os.path.join(hh.V2_DIR, 'acceptance.json')))['manifestEntries']
        geometry = ('width', 'height', 'rows', 'frames_per_row', 'frame_width', 'frame_height', 'row_directions', 'flip_hint')
        for entry in record['manifestEntries']:
            self.assertEqual({k: entry[k] for k in geometry}, {k: v2[0][k] for k in geometry})
            self.assertRegex(entry['key'], r'^House_Hero_[A-Z][a-z]+_V1\.(None|Night)$')
        for theme in hh.THEMES:
            self.assertTrue(all(record['designs'][theme]['checks'].values()), theme)
            for suffix in ('None', 'Night'):
                img = self.sheet(theme, suffix)
                self.assertEqual((img.width, img.height), (448, 336))

    def test_closed_day_is_the_accepted_picture_in_every_column(self):
        self.build(review=False)
        day = self.sheet('charmander', 'None')
        source = pngio.read(os.path.join(self.src, 'charmander-fixed.png'))
        for c in range(4):
            self.assertEqual(bytes(day.crop(c * 112, 0, c * 112 + 112, 112).rgba), bytes(source.rgba))
        copied = os.path.join(self.out, 'accepted', 'source', 'charmander.png')
        self.assertEqual(open(copied, 'rb').read(), open(os.path.join(self.src, 'charmander-fixed.png'), 'rb').read())

    def test_door_rows_change_only_the_leaf_and_keep_alpha(self):
        self.build(review=False)
        day = self.sheet('mudkip', 'None')
        closed = day.crop(0, 0, 112, 112)
        ajar = day.crop(0, 112, 112, 224)
        opened = day.crop(0, 224, 112, 336)
        self.assertEqual(bytes(closed.rgba[3::4]), bytes(opened.rgba[3::4]))
        for y in range(112):
            for x in range(112):
                inside = hh.in_box(x, y, DOOR_BOX)
                if not inside:
                    self.assertEqual(opened.pixel(x, y), closed.pixel(x, y))
                    self.assertEqual(ajar.pixel(x, y), closed.pixel(x, y))
                else:
                    self.assertEqual(opened.pixel(x, y)[:3], hh.INTERIOR)
        # Ajar: V2's proportion, 13 of the 16 leaf columns kept on the hinge side, 3 open.
        opened_columns = [x for x in range(DOOR_BOX[0], DOOR_BOX[2]) if ajar.pixel(x, 100)[:3] == hh.INTERIOR]
        self.assertEqual(opened_columns, [61, 62, 63])

    def test_night_grades_by_v2_flickers_only_glass_and_keeps_alpha(self):
        self.build(review=False)
        night = self.sheet('pikachu', 'Night')
        day = self.sheet('pikachu', 'None')
        self.assertEqual(bytes(night.rgba[3::4]), bytes(day.rgba[3::4]))
        self.assertEqual(night.pixel(50, 60)[:3], (152, 84, 79))            # a V2 color, exactly
        ramp = [night.pixel(30 + 112 * c, 65)[:3] for c in range(4)]        # glass
        self.assertEqual(ramp, [(255, 212, 123), (252, 208, 121), (248, 204, 118), (245, 200, 116)])
        roof = night.pixel(50, 30)[:3]
        self.assertNotEqual(roof, ROOF)
        self.assertEqual(roof, hh.graded(ROOF, hh.learn_night(pngio.read(hh.V2_DAY), pngio.read(hh.V2_NIGHT))))
        # The open row's revealed interior is the interior at night too.
        self.assertEqual(night.pixel(56, 224 + 100)[:3], hh.INTERIOR)

    def test_the_fitted_night_keeps_every_hue(self):
        night = hh.learn_night(pngio.read(hh.V2_DAY), pngio.read(hh.V2_NIGHT))
        self.assertLessEqual(night['grade']['fitToV2']['meanWorstChannelError'], 16)
        for day in [(60, 170, 220), (200, 40, 40), (80, 180, 60), (250, 220, 120), ROOF]:
            graded = hh.graded(day, night)
            # Darker, and the dominant channel (the color's family) unchanged: the cool
            # tint may reorder the two weaker channels, never which one leads.
            self.assertLess(sum(graded), sum(day))
            self.assertEqual(max(range(3), key=lambda c: day[c]), max(range(3), key=lambda c: graded[c]), day)

    def test_two_runs_write_the_same_bytes(self):
        first = self.build(review=False)
        second = self.build(review=False)
        self.assertEqual(first, second)

    def test_refuses_what_is_not_the_accepted_shape(self):
        pngio.write(os.path.join(self.src, 'riolu-fixed.png'), pngio.Image(120, 120, bytearray(120 * 120 * 4)))
        with self.assertRaisesRegex(hh.BuildError, 'riolu: 120x120'):
            self.build(review=False)

    def test_refuses_a_missing_or_doubled_design_and_an_unmasked_one(self):
        os.remove(os.path.join(self.src, 'shinx-fixed.png'))
        with self.assertRaisesRegex(hh.BuildError, 'shinx: expected exactly one PNG'):
            self.build(review=False)
        pngio.write(os.path.join(self.src, 'shinx-fixed.png'), design())
        json.dump({}, open(self.masks, 'w'))
        with self.assertRaisesRegex(hh.BuildError, 'no row in masks.json'):
            self.build(review=False)

    def test_glass_is_the_closed_pane_never_the_outline_running_past_the_box(self):
        src = pngio.read(os.path.join(self.src, 'bulbasaur-fixed.png'))
        pane = hh.glass_pixels(src, {'glass': [WINDOW_BOX]})
        self.assertEqual(len(pane), 10 * 10)
        # A box cutting through the pane: the run touches its edge and is not glass.
        self.assertEqual(hh.glass_pixels(src, {'glass': [[28, 58, 38, 72]]}), set())
        # The silhouette outline (x 20) runs out of any box: never glass.
        self.assertEqual(hh.glass_pixels(src, {'glass': [[18, 50, 23, 80]]}), set())
        # A closed speck smaller than a pane is frame shading, not glass.
        speck = pngio.Image(src.width, src.height, bytearray(src.rgba))
        for x in (50, 51):
            i = (55 * hh.CELL + x) * 4
            speck.rgba[i:i + 3] = bytes(OUTLINE)
        self.assertEqual(hh.glass_pixels(speck, {'glass': [[46, 50, 56, 60]]}), set())
        # A painted reflection joins the pane only when listed as a glass color.
        self.assertEqual(len(hh.glass_pixels(src, {'glass': [WINDOW_BOX], 'glass_max_luma': 5})), 0)
        self.assertEqual(len(hh.glass_pixels(src, {'glass': [WINDOW_BOX], 'glass_max_luma': 5,
                                                   'glass_colors': [list(OUTLINE)]})), 100)

    def test_refuses_a_mask_outside_the_cell(self):
        json.dump({theme: {'door': [48, 88, 64, 113], 'glass': []} for theme in hh.THEMES}, open(self.masks, 'w'))
        with self.assertRaisesRegex(hh.BuildError, 'outside the cell'):
            self.build(review=False)


if __name__ == '__main__':
    unittest.main()
