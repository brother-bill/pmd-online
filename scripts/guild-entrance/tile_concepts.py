"""
The guild entrance's concepts (doc 87 §3.5, ticket G-2, #6763), built from
REAL tiles (owner 2026-12-15, after turning down the PixelLab round: "Build
the entrance from those real tiles first ... then clean every pixel by hand
with pixelart_workbench and reduce colours to the square's own palette. No
soft gradients, no airbrushed glow, no blurry edges, no noise"):

- **Square v5's own art**: its lamp post, its lantern, Xatu's carpet (the
  banner's pennant is cut from it), Ampharos's sand pad and its grass blades
  (the rims).
- **PMDO's tiles** (PMDCollab/RawAsset, `Tile/8x8/`): CanyonCamp's cliff
  strata for the stairwell's walls, at 1:1.
- **Explorers of Sky's earth stairs** (`feature/zone/eos/p01p03a-png-878/frame0.png`
  on the CDN, see `EARTH_STAIRS`): worn, wavy-edged earth steps with small
  stones, their colors split into three tones on v5's stone ramp.

Nothing is drawn here. The script cuts, places and maps colors, and replays
the banner's hand edits made in PixelLab's pixelart_workbench (its corners
and outline, `BANNER_CORNERS`). The night is not
painted into anything: it comes from the square's lamp system, the station
lights of `square-v5-station-lights.ts` (doc 87 §3.5.5).

    python3 -I scripts/guild-entrance/tile_concepts.py build <v5-export> <sources> <out>
        <sources> holds CanyonCamp.png and p01p03a.png. Writes <out>/H1 and
        <out>/H2 (doc 87 §3.5.3: the stairwell east of Ampharos's shop, its
        rim the square's sand pad or its grass blades over the earth), each a
        whole v5 export with `pieces.json` (what was placed where, from what).
        Cut each atlas after: python3 -I scripts/square_v5_atlas.py <out>/H1
        (and H2)
    python3 -I scripts/guild-entrance/tile_concepts.py ship <v5-export> <sources> <out>
        H2 as an upload over the live folder (G-3, #6236), built by the same
        `concept_hole` (its painting is `build`'s H2, pixel for pixel). <out> is
        the whole export, plus:
        - the painting under a name of its own bytes, `base-<fnv1a32>.png`, which
          `layers.base` names; the old `base.png` is left as it was. So a fresh
          contract always fetches its own painting, and a cached old contract its
          old one: never the stairwell's walls over undrawn grass, or a drawn hole
          with no walls;
        - a 16x8 foot collider for the banner's post, as every lamp post on v5
          has: its source lamp's own collider, moved with it to `BANNER_AT`;
        - the plants under the banner's sheet taken off too (the hole's removal
          stops at x 912; the banner reaches 935);
        - the atlas cut (`square_v5_atlas.py`, run here);
        - `publish.json`: the inputs' and outputs' sha256, the tools' versions,
          the NEW keys, the REPLACED keys (which need a purge), the upload order
          (new keys, the contract, the atlas index, then purge both replaced
          URLs) and the plants removed.
        It refuses an export that already carries the banner.
        **Any later upstream v5 re-export has to go through `ship` again** before
        it is uploaded, or the stairwell disappears from the square. The code
        follows on its own (`v5GuildStairsDrawn` reads the banner: no banner, no
        walls, no walk-into step, no lanterns), so nothing breaks; the art is
        just gone until it is shipped again.
    python3 -I scripts/guild-entrance/tile_concepts.py hall <hall-painting> <sources> <out>
        The stairs' foot in the guild hall's ladder alcove (doc 87 §3.5.4, G-3, #6236), an overlay
        the hall's scene lays on its painting (`guild-hall-stair-foot.ts`). <hall-painting> is the
        CDN's `feature/zone/eos/g01p03a-png-878/frame0.png`; <sources> holds p01p03a.png. Writes
        <out>/feature/district/guild-hall-stair-foot.png (the CDN key), previews and `publish.json`
        (see `ship_hall`).
    python3 -I scripts/guild-entrance/tile_concepts.py audit <v5-export> <concept>
        The owner's four checks, as JSON: clipped sprites (a new sheet with
        art, not outline, on its top, left or right edge), stray dark seams
        (3+ near-black pixels along a join between two pieces with light
        either side), misalignment to the tile grid (a ground piece off the
        native 8 px grid: 5327 is a crop at (52, 32) of the map, so its tiles
        start at x = 4, y = 0, mod 8) and colors outside v5's palette.

`<v5-export>` is the CDN's `feature/hub-world/square-v5/` with every sheet
unpacked from its atlas. `scripts/capture-guild-entrance-2d.cjs` loads the
concepts into the game for the captures. Needs Pillow and NumPy.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

#: Sudowoodo's stall: still in the export, dropped where the game reads the contract (`SQUARE_V5_RETIRED`).
RETIRED = ('stall-back', 'stall-counter')
GRASS = (0xb0, 0xf0, 0x78, 255)
BLACK = (0x20, 0x20, 0x20, 255)
#: The square's lamp post the banner is made from (the station lights' lantern sheet).
LAMP_SHEET = 'objects/lamp-w-hedge-s-208-393.png'
#: The banner's hand edits: the carpet's grass corners off the cloth, then a #483830
#: outline on every free edge of the pennant (each empty pixel 4-adjacent to it).
BANNER_CORNERS = [(13, 15), (14, 15), (24, 15), (25, 15), (13, 16), (25, 16), (13, 35), (25, 35)]
PENNANT = (13, 15, 26, 36)   # x0, y0, x1, y1 on the 27x50 sheet


def rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def load(path: str) -> Image.Image:
    return Image.open(path).convert('RGBA')


def map_colors(img: Image.Image, region, table) -> Image.Image:
    """The workbench's `map_colors`: simultaneous, inside the inclusive region."""
    a = np.array(img)
    x0, y0, x1, y1 = region
    sub = a[y0:y1 + 1, x0:x1 + 1]
    before = sub.copy()
    for src, dst in table.items():
        hit = (before[..., :3] == rgb(src)).all(-1) & (before[..., 3] == 255)
        sub[hit, :3] = rgb(dst)
    return Image.fromarray(a)


def remap(img: Image.Image, table) -> Image.Image:
    return map_colors(img, (0, 0, img.width - 1, img.height - 1), table)


def compose(folder: str) -> Image.Image:
    """The square as the game sorts it: the ground, then objects and plants by footY (objects first on a tie)."""
    with open(os.path.join(folder, 'square-v5.json'), encoding='utf-8') as f:
        d = json.load(f)
    img = load(os.path.join(folder, d['layers']['base']))
    objects = [o for o in d['objects'] if o['id'] not in RETIRED]
    items = [(o['footY'], 0, i, o) for i, o in enumerate(objects)] + [(p['footY'], 1, i, p) for i, p in enumerate(d['plants'])]
    for *_, o in sorted(items, key=lambda t: t[:3]):
        img.alpha_composite(load(os.path.join(folder, o['sheet'])), (o['x'], o['y']))
    return img


class Concept:
    def __init__(self, v5: str, out: str):
        shutil.rmtree(out, ignore_errors=True)
        shutil.copytree(v5, out, ignore=shutil.ignore_patterns('atlas'))
        self.out = out
        with open(os.path.join(out, 'square-v5.json'), encoding='utf-8') as f:
            self.d = json.load(f)
        self.base_name = self.d['layers']['base']
        self.base = load(os.path.join(out, self.base_name))
        self.pieces: list[dict] = []
        #: The plants `finish` took off the concept's ground, by id.
        self.removed_plants: list[str] = []

    def record(self, kind: str, name: str, rect, source: str, edges=()) -> None:
        """A placed piece. `edges` are rects of a dark line drawn on purpose (a drop into the hole),
        which the audit lists apart from stray seams."""
        self.pieces.append({'kind': kind, 'name': name, 'rect': list(rect), 'source': source, 'edges': [list(e) for e in edges]})

    def sheet(self, path: str) -> Image.Image:
        return load(os.path.join(self.out, path))

    def save_sheet(self, path: str, img: Image.Image) -> None:
        img.save(os.path.join(self.out, path))

    def add_object(self, oid: str, img: Image.Image, x: int, y: int, foot: int) -> None:
        path = f'objects/{oid}.png'
        self.save_sheet(path, img)
        self.d['objects'].append({'id': oid, 'kind': 'building', 'sheet': path, 'x': x, 'y': y, 'footY': foot})

    def finish(self, region) -> None:
        """Save; a plant standing on the concept's ground goes (its sheet would draw over it)."""
        self.base.save(os.path.join(self.out, self.base_name))
        x0, y0, x1, y1 = region
        def on_it(p):
            w, h = load(os.path.join(self.out, p['sheet'])).size
            return p['x'] < x1 and p['x'] + w > x0 and p['y'] < y1 and p['y'] + h > y0
        self.removed_plants = [p['id'] for p in self.d['plants'] if on_it(p)]
        self.d['plants'] = [p for p in self.d['plants'] if not on_it(p)]
        with open(os.path.join(self.out, 'square-v5.json'), 'w', encoding='utf-8') as f:
            json.dump(self.d, f, indent=1)
            f.write('\n')
        with open(os.path.join(self.out, 'pieces.json'), 'w', encoding='utf-8') as f:
            json.dump(self.pieces, f, indent=1)
            f.write('\n')


def banner_sheet(v5: str) -> Image.Image:
    """The Lampkeepers' banner: the square's lamp post, its lantern swapped for a pennant cut
    from Xatu's carpet (its corner and border, mirrored), the lantern as the emblem."""
    lamp = load(os.path.join(v5, LAMP_SHEET))
    carpet = load(base_path(v5))
    out = Image.new('RGBA', BANNER_SIZE, (0, 0, 0, 0))
    out.alpha_composite(lamp, (0, 0))
    a = np.array(out)
    a[16:28, 13:27] = 0                       # the lantern and its hook go; the arm stays
    out = Image.fromarray(a)
    rows = [carpet.crop((629, y0, 636, y1)) for y0, y1 in ((481, 487), (488, 492), (488, 492), (497, 504))]
    cloth = Image.new('RGBA', (13, sum(r.height for r in rows)), (0, 0, 0, 0))
    y = 0
    for r in rows:
        cloth.alpha_composite(r, (0, y))
        cloth.alpha_composite(r.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (6, y))
        y += r.height
    out.alpha_composite(cloth, (13, 15))
    out.alpha_composite(lamp.crop((15, 19, 21, 26)), (16, 22))
    a = np.array(out)
    for x, yy in BANNER_CORNERS:              # workbench: the carpet's grass corners off the cloth
        a[yy, x] = 0
    x0, y0, x1, y1 = PENNANT
    cloth_px = lambda x, yy: x0 <= x < x1 and y0 <= yy < y1 and 0 <= x < 27 and a[yy, x, 3] == 255
    edge = [(x, yy) for yy in range(y0 - 1, y1 + 1) for x in range(x0 - 1, x1 + 1)
            if 0 <= x < 27 and a[yy, x, 3] == 0 and any(cloth_px(x + dx, yy + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for x, yy in edge:                         # workbench: the pennant's outline
        a[yy, x] = (*rgb('#483830'), 255)
    return Image.fromarray(a)


#: The hole east of Ampharos's shop (owner 2026-12-15), on the 8 px grid: its outline (the rim's
#: inner edge), the stair head on its south edge, five steps going north and down.
HOLE = {'x0': 836, 'x1': 900, 'y0': 440, 'y1': 504, 'cx': 868, 'steps': 5}
#: The walls' three hard tones per face, the square's own browns. Light comes from the upper left,
#: so the west wall (facing east, away from it) is the dark one and the east wall the lit one.
FACES = {'west': ('#483830', '#685840', '#906830'), 'east': ('#906830', '#c89838', '#e8d088'),
         'back': ('#685840', '#906830', '#c89838')}
#: A step's three tones (EoS's own light, mid and dark zones), one rung darker each step down.
STEP_RAMP = ('#f8f8a8', '#f0e888', '#e8d088', '#c89838', '#906830', '#685840', '#483830')
DROP = '#483830'
#: EoS's earth stairs, the ones cut into the cliffs on `feature/zone/eos/p01p03a-png-878/frame0.png`:
#: worn, wavy-edged earth steps with small stones (owner 2026-12-15: "natural earth/stone steps with
#: slightly irregular, worn edges and small stones ... not uniform rectangles"). Its treads are x 192
#: to 240 (48 wide, the widest step's width), one step every 8 rows from y 304; its 12 colors split
#: at these brightnesses into the tread (light), the worn edge (mid) and the drop (dark).
EARTH_STAIRS = {'x': 192, 'y': 304, 'light': 190, 'mid': 150}
#: Worn ends, a step's rows from its back (row 0) to its front: how far each end stands in from the
#: wall: the back corners are worn round (a stagger on alternate rows read as a dashed line).
WORN_INSET = (2, 1, 0, 0, 0, 0, 0, 0)
#: The square's lamp posts carry nothing here: the light is two lanterns over the opening, station-
#: light rows hung on the banner (doc 87 §3.5.5; the owner kept them, 2026-12-15).
BANNER_AT = (908, 400)
BANNER_ID = 'guild-portal-banner'
#: The banner's sheet (`banner_sheet`); it stands on its bottom row (footY 449).
BANNER_SIZE = (27, 50)


def strata_bands(canyon: Image.Image) -> np.ndarray:
    """CanyonCamp's cliff strata as three bands (0 dark, 1 mid, 2 light), merged into large organic
    shapes (a 7x7 majority): the sixth round's earth, which the owner liked ("organic, irregular
    dirt with natural texture", 2026-12-15; the seventh round's flat row stripes were turned down)."""
    from PIL import ImageFilter
    rgb_ = np.array(canyon.crop((0, 96, 128, 160)).convert('RGB')).astype(float)
    lum = rgb_[..., 0] * .299 + rgb_[..., 1] * .587 + rgb_[..., 2] * .114
    lo, hi = np.percentile(lum, [38, 72])
    band = np.where(lum < lo, 0, np.where(lum < hi, 1, 2)).astype(np.uint8)
    return np.array(Image.fromarray(band * 100).filter(ImageFilter.ModeFilter(7))) // 100


def lift_smudges(band: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """The owner's "few dark smudges": a dark blob (band 0) floating inside a wall face, not
    touching the hole's rim (its left, top or right edge), goes to the face's mid tone. The
    dark that runs along the rim, the shadow under the lip and the walls' edges, stays."""
    h, w = band.shape
    out = band.copy()
    seen = np.zeros_like(band, bool)
    for sy in range(h):
        for sx in range(w):
            if seen[sy, sx] or band[sy, sx] != 0 or faces[sy, sx] == '':
                continue
            stack, blob, edge = [(sy, sx)], [], False
            seen[sy, sx] = True
            while stack:
                y, x = stack.pop()
                blob.append((y, x))
                edge |= x == 0 or y == 0 or x == w - 1
                for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and band[ny, nx] == 0 and faces[ny, nx] == faces[y, x]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            if not edge:
                for y, x in blob:
                    out[y, x] = 1
    return out


def blades(v5base: Image.Image, box) -> Image.Image:
    """The square's grass blades off the edge of Ampharos's sand pad, without the sand."""
    a = np.array(v5base.crop(box))
    i = a.astype(int)
    a[~((i[..., 1] > i[..., 0] + 20) & (i[..., 1] > i[..., 2] + 20)), 3] = 0
    return Image.fromarray(a)


def step_rect(k: int) -> tuple[int, int, int, int]:
    """Step k's box (x, y, w, h), the nearest (k = 0) first: 48 px wide and 6 narrower each step
    down, 8 deep, on the steps' middle line. Step 0 is the walk-into strip `SQUARE_V5_GUILD_STEP`."""
    w = 48 - 6 * k
    return HOLE['cx'] - w // 2, HOLE['y1'] - 8 * (k + 1), w, 8


def base_path(v5: str) -> str:
    """The export's ground painting, as its contract names it (`layers.base`)."""
    with open(os.path.join(v5, 'square-v5.json'), encoding='utf-8-sig') as f:
        return os.path.join(v5, json.load(f)['layers']['base'])


def concept_hole(v5: str, src: str, out: str, variant: str = 'H1') -> Concept:
    """The guild's stairwell east of Ampharos's shop, modeled on PMD's down-stairs and EoS's cave
    mouths (owner 2026-12-15): five EoS steps going down away from the player, each narrower and a
    hard band darker, between rock side walls that show more the deeper the step, into a black
    arch. H1's rim is the square's own sand-pad edging, H2's the square's grass blades hanging over
    the earth. Two lanterns over the opening (station lights); the banner at the north-east."""
    c = Concept(v5, out)
    canyon = load(os.path.join(src, 'CanyonCamp.png'))
    v5base = load(base_path(v5))
    x0, x1, y0, y1, cx, n = (HOLE[k] for k in ('x0', 'x1', 'y0', 'y1', 'cx', 'steps'))
    px = np.array(c.base)
    col = lambda h: np.array([*rgb(h), 255], np.uint8)
    steps_top = y1 - 8 * n
    widths = [step_rect(k)[2] for k in range(n)]
    faces = np.full((y1 - y0, x1 - x0), '', dtype=object)    # which wall face each pixel of the hole is
    for y in range(y0, y1):
        for x in range(x0, x1):
            if y < steps_top:
                faces[y - y0, x - x0] = 'back'
            else:
                w = widths[(y1 - 1 - y) // 8]
                if not cx - w // 2 <= x < cx + w // 2:
                    faces[y - y0, x - x0] = 'west' if x < cx else 'east'
    strata = strata_bands(canyon)
    band = lift_smudges(np.array([[strata[(y % 64), x % 128] for x in range(x1 - x0)] for y in range(y1 - y0)]), faces)
    for y in range(y0, y1):                               # the walls, where the steps are not
        for x in range(x0, x1):
            face = faces[y - y0, x - x0]
            if face:
                px[y, x] = col(FACES[face][band[y - y0, x - x0]])
    c.record('ground', 'walls', (x0, y0, x1, y1), 'PMDO CanyonCamp cliff strata (0,96)-(128,160), three tones a face in organic shapes (7x7 majority), dark blobs off the rim lifted to mid')
    earth = load(os.path.join(src, 'p01p03a.png'))        # EoS's earth stairs (see EARTH_STAIRS)
    def wall_at(y: int, x: int) -> np.ndarray:            # the wall a step's worn corner shows
        return col(FACES['west' if x < cx else 'east'][band[y - y0, x - x0]])
    for k in range(n):                                    # the steps, nearest first
        w, xl = widths[k], cx - widths[k] // 2
        top = y1 - 8 * (k + 1)
        ex, ey = EARTH_STAIRS['x'] + (48 - w) // 2, EARTH_STAIRS['y'] + 8 * (k % 2)
        a = np.array(earth.crop((ex, ey, ex + w, ey + 8)).transpose(Image.Transpose.FLIP_TOP_BOTTOM))
        # its own light, mid and dark (the tread, the worn edge, the drop) as three tones a rung
        # down the stone ramp each step, so the flight darkens softly into the opening; lone
        # pixels merged (a 3x3 majority), the small stones and the wavy edges kept
        from PIL import ImageFilter
        lum = a[..., 0] * .299 + a[..., 1] * .587 + a[..., 2] * .114
        tone = np.where(lum >= EARTH_STAIRS['light'], 2, np.where(lum >= EARTH_STAIRS['mid'], 1, 0)).astype(np.uint8)
        tone = np.array(Image.fromarray(tone * 100).filter(ImageFilter.ModeFilter(3))) // 100
        sh = 2 + k                                        # the west wall's shadow on it, wider the deeper
        tone[:, :sh] = np.maximum(tone[:, :sh].astype(int) - 1, 0)
        light, mid, dark = (STEP_RAMP[min(k + d, 6)] for d in (0, 2, 3))
        for t_, h in ((2, light), (1, mid), (0, dark)):
            a[tone == t_, :3] = rgb(h)
        a[..., 3] = 255
        a[:, 0, :3] = rgb(DROP)
        a[:, -1, :3] = rgb(DROP)
        px[top:top + 8, xl:xl + w] = a
        # worn: the step's back corners are gone, and its ends stand a pixel in on alternate rows
        for r in range(8):
            inset = WORN_INSET[r]
            if inset:
                for xx in list(range(xl, xl + inset)) + list(range(xl + w - inset, xl + w)):
                    px[top + r, xx] = wall_at(top + r, xx)
                px[top + r, xl + inset] = col(DROP)
                px[top + r, xl + w - inset - 1] = col(DROP)
    ends = [(cx - widths[k] // 2 + dx, y1 - 8 * (k + 1), cx - widths[k] // 2 + dx + 1, y1 - 8 * k)
            for k in range(n) for dx in (0, widths[k] - 1)]   # where each step butts its walls: drawn on purpose
    c.record('ground', 'steps', (cx - widths[0] // 2, steps_top, cx + widths[0] // 2, y1),
             'EoS g01p01a stair, cleaned; each step flipped to fall away, narrower, three tones a rung darker, the west wall\'s shadow',
             edges=ends)
    ow, ox = widths[-1] - 4, cx - (widths[-1] - 4) // 2       # the opening: flat black, arched
    for y in range(steps_top - 18, steps_top):
        inset = {0: 4, 1: 2, 2: 1}.get(y - (steps_top - 18), 0)
        px[y, ox + inset:ox + ow - inset] = col('#202020')
    px[y0:y1, x0] = col(DROP)                             # the drop, along west, north and east
    px[y0:y1, x1 - 1] = col(DROP)
    px[y0, x0:x1] = col(DROP)
    c.record('object', 'outline', (x0, y0, x1, y1), 'the drop into the hole, #483830', edges=[(x0, y0, x0 + 1, y1), (x1 - 1, y0, x1, y1), (x0, y0, x1, y0 + 1)])
    c.base = Image.fromarray(px)
    if variant == 'H1':
        # the square's own path edging: Ampharos's sand pad, cut in nine and laid round the hole
        piece = lambda bx, by, w=8, h=8: v5base.crop((bx, by, bx + w, by + h))
        ax0, ay0, ax1, ay1 = x0 - 10, y0 - 10, x1 + 10, y1 + 10
        apron = Image.new('RGBA', (ax1 - ax0, ay1 - ay0))
        for yy in range(0, ay1 - ay0, 16):
            for xx in range(0, ax1 - ax0, 16):
                apron.alpha_composite(piece(740, 496, 16, 16), (xx, yy))
        for xx in range(8, ax1 - ax0 - 8, 8):
            apron.alpha_composite(piece(740, 468), (xx, 0))
            apron.alpha_composite(piece(740, 534), (xx, ay1 - ay0 - 8))
        for yy in range(8, ay1 - ay0 - 8, 8):
            apron.alpha_composite(piece(708, 496), (0, yy))
            apron.alpha_composite(piece(806, 496), (ax1 - ax0 - 8, yy))
        for (bx, by), (dx, dy) in (((708, 468), (0, 0)), ((806, 468), (ax1 - ax0 - 8, 0)),
                                   ((708, 534), (0, ay1 - ay0 - 8)), ((806, 534), (ax1 - ax0 - 8, ay1 - ay0 - 8))):
            apron.alpha_composite(piece(bx, by), (dx, dy))
        hole = c.base.crop((x0, y0, x1, y1))
        c.base.paste(apron, (ax0, ay0))
        c.base.paste(hole, (x0, y0))
        c.record('object', 'rim', (ax0, ay0, ax1, ay1), "v5 Ampharos's sand pad (708,468)-(814,542), nine pieces")
    else:
        # a grass lip over the earth: the square's grass blades hanging over the north and side edges
        top = blades(v5base, (716, 468, 804, 476))
        for xx in range(x0, x1, top.width):
            c.base.alpha_composite(top.crop((0, 0, min(top.width, x1 - xx), 8)), (xx, y0 - 2))
        left, right = blades(v5base, (708, 476, 716, 532)), blades(v5base, (806, 476, 814, 532))
        for yy in range(y0, y1, left.height):
            h = min(left.height, y1 - yy)
            c.base.alpha_composite(left.crop((0, 0, 8, h)), (x0 - 3, yy))
            c.base.alpha_composite(right.crop((0, 0, 8, h)), (x1 - 5, yy))
        c.record('object', 'rim', (x0 - 3, y0 - 2, x1 + 3, y1), "v5 grass blades off Ampharos's sand pad's edges, without the sand")
    bx, by = BANNER_AT                                    # the banner carries the opening's lanterns
    c.add_object(BANNER_ID, banner_sheet(v5), bx, by, by + BANNER_SIZE[1] - 1)
    c.record('object', 'banner', (bx, by, bx + 27, by + 50), 'v5 lamp post, carpet and lantern, cleaned in pixelart_workbench')
    c.finish(region=(x0 - 12, y0 - 12, x1 + 12, y1 + 12))
    return c


#: Where the export lives on the asset server (`docs/asset-cdn.md`).
CDN_FOLDER = 'https://assets.tahatime.com/feature/hub-world/square-v5/'


def sha256(path: str) -> str:
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def tree_hashes(folder: str, skip=()) -> dict[str, str]:
    """Every file under `folder` (POSIX paths relative to it) and its sha256, sorted."""
    out: dict[str, str] = {}
    for root, _, files in os.walk(folder):
        for f in files:
            rel = os.path.relpath(os.path.join(root, f), folder).replace(os.sep, '/')
            if rel not in skip:
                out[rel] = sha256(os.path.join(root, f))
    return dict(sorted(out.items()))


def banner_collider(contract: dict, v5: str) -> list[int]:
    """The banner post's foot, as every lamp post on v5 has one (16x8 at its foot): the source
    lamp's own collider (the one contract collider touching that lamp's sheet; it hangs a few px
    below it), moved with the post to `BANNER_AT`."""
    lamp = next(o for o in contract['objects'] if o['sheet'] == LAMP_SHEET)
    w, h = load(os.path.join(v5, LAMP_SHEET)).size
    own = [c for c in contract['colliders']
           if c[0] < lamp['x'] + w and c[0] + c[2] > lamp['x'] and c[1] < lamp['y'] + h and c[1] + c[3] > lamp['y']]
    if len(own) != 1:
        raise ValueError(f"{lamp['id']} should carry one collider inside its sheet, found {own}")
    cx, cy, cw, ch = own[0]
    bx, by = BANNER_AT
    return [bx + cx - lamp['x'], by + cy - lamp['y'], cw, ch]


def ship(v5: str, src: str, out: str) -> dict:
    """H2 as the upload to the live square: `concept_hole`'s H2 (pixel for pixel `build`'s), then
    what an upload over the live folder needs. Returns, and writes as `<out>/publish.json`, the
    upload plan. See the module docstring."""
    import platform
    import PIL
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    import square_v5_atlas as atlas

    with open(os.path.join(v5, 'square-v5.json'), encoding='utf-8-sig') as f:
        upstream = json.load(f)
    if any(o['id'] == BANNER_ID for o in upstream['objects']):
        raise ValueError(f'{v5} already carries {BANNER_ID}: ship the upstream export, not a shipped one')
    old_base = upstream['layers']['base']
    inputs = {f'v5/{k}': v for k, v in tree_hashes(v5, skip={'publish.json', 'pieces.json'}).items()
              if not k.startswith('atlas/')}
    inputs.update({f'sources/{n}': sha256(os.path.join(src, n)) for n in ('CanyonCamp.png', 'p01p03a.png')})

    c = concept_hole(v5, src, out, 'H2')
    # The banner's sheet stands east of the hole's removal (it stops at x 912): what grows
    # under it goes too, or a tuft peeks round the post.
    bx, by = BANNER_AT
    bw, bh = BANNER_SIZE
    def under_banner(p):
        w, h = load(os.path.join(out, p['sheet'])).size
        return p['x'] < bx + bw and p['x'] + w > bx and p['y'] < by + bh and p['y'] + h > by
    widened = [p['id'] for p in c.d['plants'] if under_banner(p)]
    c.d['plants'] = [p for p in c.d['plants'] if not under_banner(p)]

    # (a) The painting under a name of its own bytes; the old key is left as it was.
    with open(os.path.join(out, old_base), 'rb') as f:
        painting = f.read()
    base_key = f'base-{atlas.fnv1a32(painting)}.png'
    os.replace(os.path.join(out, old_base), os.path.join(out, base_key))
    shutil.copyfile(os.path.join(v5, old_base), os.path.join(out, old_base))
    c.d['layers']['base'] = base_key
    # (b) The post's foot.
    collider = banner_collider(c.d, v5)
    c.d['colliders'].append(collider)
    with open(os.path.join(out, 'square-v5.json'), 'w', encoding='utf-8') as f:
        json.dump(c.d, f, indent=1)
        f.write('\n')

    index = atlas.pack(out)
    atlas_png = f"{atlas.ATLAS_DIR}/{index['meta']['image']}"
    with open(os.path.join(out, 'square-v5.json'), 'rb') as f:
        contract_fnv = atlas.contract_fingerprint(f.read())
    if index['meta']['contract'] != contract_fnv:
        raise AssertionError('the atlas was cut from another contract')
    banner_key = f'objects/{BANNER_ID}.png'
    new = [banner_key, base_key, atlas_png]
    replaced = [atlas.CONTRACT, f'{atlas.ATLAS_DIR}/{atlas.INDEX}']
    outputs = tree_hashes(out, skip={'publish.json'})
    # Everything else in <out> is the live folder's own bytes, the old painting included.
    stray = [k for k, h in outputs.items() if k not in new + replaced + ['pieces.json'] and inputs.get(f'v5/{k}') != h]
    if stray:
        raise AssertionError(f'changed but not in the upload: {stray}')
    plan = {
        'what': "doc 87 §3.5's H2 stairwell and the Lampkeepers' banner on square v5 (G-3, #6236)",
        'folder': CDN_FOLDER,
        'tools': {'python': platform.python_version(), 'pillow': PIL.__version__, 'numpy': np.__version__},
        'inputs': inputs,
        'outputs': outputs,
        'contract_fnv': contract_fnv,
        'new': new,
        'replaced': replaced,
        'upload': [*({'put': k, 'why': 'new key'} for k in new),
                   {'put': replaced[0], 'why': 'replaces the live contract; it names the new painting'},
                   {'put': replaced[1], 'why': 'replaces the live atlas index; it names the new atlas png'},
                   *({'purge': CDN_FOLDER + k} for k in replaced)],
        'collider_added': collider,
        'removed_plants': {'hole': c.removed_plants, 'banner': widened},
    }
    with open(os.path.join(out, 'publish.json'), 'w', encoding='utf-8') as f:
        json.dump(plan, f, indent=1)
        f.write('\n')
    return plan


#: The guild hall's painting, Explorers of Sky's guild middle level (`GUILD_HALL_IMAGE`), 1:1.
HALL_IMAGE = 'feature/zone/eos/g01p03a-png-878/frame0.png'
#: Where the foot goes up for upload: the key `GUILD_HALL_STAIR_FOOT.file` names.
HALL_FOOT_KEY = 'feature/district/guild-hall-stair-foot.png'
#: The stairs' foot in the hall's ladder alcove (doc 87 §3.5.4), on the hall's painting. The
#: ladder stands at x 319 to 342 (`ladder`, end exclusive), from y 32 (in the dark over the roof) to
#: its foot on the alcove floor; behind it are the roof's root band over the alcove (down to y
#: `band`), then the brick vault. `x0..x1, y0..y1` is the sheet's box. The steps rise north from the
#: alcove `floor` on the ladder's middle `cx`, `widths` from the foot up (every one covers the
#: ladder), and the tunnel's mouth, as wide as the head step, opens in the vault from `mouth_top`
#: down to the head of the steps. The rubble ring of the hole east of the ladder starts at x 350;
#: nothing here reaches it.
HALL_FOOT = {'x0': 306, 'x1': 360, 'y0': 28, 'y1': 182, 'ladder': (319, 343), 'band': 94,
             'band_from': (344, 345), 'cx': 331, 'floor': 178, 'widths': (30, 30, 28, 28, 26, 26),
             'mouth_top': 98}
#: The hall's dark over the roof (the painting's background).
HALL_VOID = '#17173f'
#: H2's colors as the hall's own (doc 87 §3.5.4: "in its own colors"). Each step's seven-rung ramp
#: is the alcove floor's earth, light to dark, in `STEP_RAMP`'s order; the opening and its drop line
#: are the painted hole's beside the ladder (its dark and its rim, x 352 to 376, y 168 to 178).
HALL_COLORS = {**dict(zip(STEP_RAMP, ('#f7cf57', '#efaf57', '#dfa74f', '#d79f47', '#c7772f', '#af672f', '#9f5727'))),
               DROP: '#4f3f27', '#202020': '#573f47'}


def hall_foot(hall_png: str, src: str) -> tuple[Image.Image, dict]:
    """The stairs' foot in the hall's ladder alcove (doc 87 §3.5.4, G-3, #6236), cut the way
    `concept_hole` cuts the H2 stairwell on the square and in the hall's own colors
    (`HALL_COLORS`). The alcove's brick vault, its roof and its rubble stay the painting's own; only
    the ladder goes:

    - over the roof and across its root band, the ladder's columns are the band's own clean
      columns just east of it (`band_from`), row by row (the dark where those are dark);
    - in the vault, the tunnel to the square opens: H2's flat arched opening with its drop line,
      as wide as the head step, the vault's brick carried over the ladder's last rungs above it;
    - below it, H2's steps from EoS's earth stairs (`EARTH_STAIRS`), not flipped: as EoS draws
      them, rising north out of the alcove, each a rung darker into the tunnel, with H2's tones, the
      west wall's shadow, the worn back corners and the dark line at each end.

    Nothing is drawn: every pixel is cut, placed or mapped, and every color is the painting's own
    (`hall_audit`). Returns the sheet (transparent wherever the painting is left as it is) and its
    record."""
    hall = load(hall_png)
    if hall.size != (696, 456):
        raise ValueError(f'{hall_png} is {hall.size}, not the hall painting (696x456)')
    f = HALL_FOOT
    x0, x1, y0, y1 = f['x0'], f['x1'], f['y0'], f['y1']
    lx0, lx1 = f['ladder']
    cx, floor, widths = f['cx'], f['floor'], f['widths']
    col = lambda h: np.array([*rgb(HALL_COLORS.get(h, h)), 255], np.uint8)
    painting = np.array(hall)
    px = painting.copy()
    n = len(widths)
    steps_top = floor - 8 * n
    mouth_top = f['mouth_top']
    ow = widths[-1]
    ox = cx - ow // 2
    if not (ox <= lx0 and ox + ow >= lx1 and all(cx - w // 2 <= lx0 and cx - w // 2 + w >= lx1 for w in widths)):
        raise ValueError('every step and the mouth must cover the ladder')

    # Over the roof and across its root band: the band's own columns east of the ladder.
    bx0, bx1 = f['band_from']
    for y in range(y0, f['band']):
        for x in range(lx0, lx1):
            px[y, x] = painting[y, bx0 + (x - lx0) % (bx1 - bx0)]

    # The tunnel's mouth (H2's opening: flat, arched, the drop line round its top and sides) and,
    # above its shoulders, the vault's brick carried over the ladder's rungs from just east of it.
    arch = (5, 3, 2, 1)
    inside = lambda x, y: (mouth_top <= y < steps_top and
                           ox + (arch[y - mouth_top] if y - mouth_top < len(arch) else 0) <= x
                           < ox + ow - (arch[y - mouth_top] if y - mouth_top < len(arch) else 0))
    for y in range(f['band'], steps_top):
        for x in range(lx0 - 1, lx1 + 1):
            if inside(x, y):
                rim = not (inside(x - 1, y) and inside(x + 1, y) and inside(x, y - 1))
                px[y, x] = col(DROP if rim else '#202020')
            elif lx0 <= x < lx1:
                px[y, x] = painting[y, lx1 + (x - lx0) % 4]

    # The steps, the foot first.
    from PIL import ImageFilter
    earth = load(os.path.join(src, 'p01p03a.png'))
    for k, w in enumerate(widths):
        xl = cx - w // 2
        st = floor - 8 * (k + 1)
        ex, ey = EARTH_STAIRS['x'] + (48 - w) // 2, EARTH_STAIRS['y'] + 8 * (k % 2)
        a = np.array(earth.crop((ex, ey, ex + w, ey + 8)))   # as EoS draws them: rising away
        lum = a[..., 0] * .299 + a[..., 1] * .587 + a[..., 2] * .114
        tone = np.where(lum >= EARTH_STAIRS['light'], 2, np.where(lum >= EARTH_STAIRS['mid'], 1, 0)).astype(np.uint8)
        tone = np.array(Image.fromarray(tone * 100).filter(ImageFilter.ModeFilter(3))) // 100
        sh = 2 + k                                           # the west wall's shadow, wider further in
        tone[:, :sh] = np.maximum(tone[:, :sh].astype(int) - 1, 0)
        light, mid, dark = (STEP_RAMP[min(k + d, 6)] for d in (0, 2, 3))
        for t_, h in ((2, light), (1, mid), (0, dark)):
            a[tone == t_, :3] = rgb(HALL_COLORS[h])
        a[..., 3] = 255
        a[:, 0, :3] = rgb(HALL_COLORS[DROP])
        a[:, -1, :3] = rgb(HALL_COLORS[DROP])
        px[st:st + 8, xl:xl + w] = a
        for r in range(8):                                   # worn: the back corners (its top rows)
            inset = WORN_INSET[r]
            if inset:
                for xx in list(range(xl, xl + inset)) + list(range(xl + w - inset, xl + w)):
                    # the alcove's own pixel there, or (over the ladder) the one just past it
                    px[st + r, xx] = painting[st + r, xx if not lx0 <= xx < lx1 else (lx0 - 1 if xx < cx else lx1)]
                px[st + r, xl + inset] = col(DROP)
                px[st + r, xl + w - inset - 1] = col(DROP)

    changed = (px != painting).any(-1)
    # The sheet carries what changed, and the ladder's whole footprint (where it was not the dark
    # already) even where the pixel laid there is the one it hid, so the ladder is gone by the sheet
    # alone, whatever draws under it.
    laid = changed.copy()
    laid[32:floor, lx0:lx1] |= ~(painting[32:floor, lx0:lx1, :3] == rgb(HALL_VOID)).all(-1)
    sheet = px[y0:y1, x0:x1].copy()
    sheet[~laid[y0:y1, x0:x1]] = 0
    record = {
        'key': HALL_FOOT_KEY,
        'at': [x0, y0],
        'size': [x1 - x0, y1 - y0],
        'over': HALL_IMAGE,
        'mouth': [ox, mouth_top, ow, steps_top - mouth_top],
        'steps': [[cx - w // 2, floor - 8 * (k + 1), w, 8] for k, w in enumerate(widths)],
        'colors': dict(HALL_COLORS),
        'changed_px': int(changed.sum()),
        'laid_px': int(laid.sum()),
    }
    return Image.fromarray(sheet), record


def hall_audit(hall_png: str, sheet: Image.Image, at) -> list[str]:
    """What `hall_foot` promises, checked on its sheet: every pixel it lays is opaque and one of
    the painting's own colors, and it lays one on every pixel of the ladder (x 319 to 342, from its
    top over the roof to the alcove floor) that is not the hall's dark."""
    hall = np.array(load(hall_png))
    a = np.array(sheet)
    problems = []
    if not set(np.unique(a[..., 3])) <= {0, 255}:
        problems.append('a pixel neither opaque nor clear')
    palette = set(map(tuple, hall[..., :3].reshape(-1, 3)))
    alien = {tuple(int(v) for v in p[:3]) for p in a.reshape(-1, 4) if p[3] and tuple(p[:3]) not in palette}
    if alien:
        problems.append(f'{len(alien)} colors not in the painting: ' + ', '.join('#%02x%02x%02x' % c for c in sorted(alien)))
    ax, ay = at
    lx0, lx1 = HALL_FOOT['ladder']
    void = rgb(HALL_VOID)
    missed = [(x, y) for y in range(32, HALL_FOOT['floor']) for x in range(lx0, lx1)
              if tuple(hall[y, x, :3]) != void and not a[y - ay, x - ax, 3]]
    if missed:
        problems.append(f'{len(missed)} ladder pixels left showing, first {missed[0]}')
    return problems


def ship_hall(hall_png: str, src: str, out: str) -> dict:
    """The foot as an upload, refused if it breaks `hall_audit`: `<out>/<HALL_FOOT_KEY>` (the CDN
    key's own path), a preview of the painting with it laid on (`<out>/hall-preview.png`, and 4x of
    the alcove, `hall-preview-alcove-4x.png`), and `publish.json` (the inputs' sha256, the key, the
    sheet's sha256 and its pixels' sha256, where it is laid, the mouth and the steps)."""
    import platform
    import PIL
    sheet, record = hall_foot(hall_png, src)
    problems = hall_audit(hall_png, sheet, record['at'])
    if problems:
        raise AssertionError(f'the foot breaks its own rules: {problems}')
    os.makedirs(os.path.join(out, os.path.dirname(HALL_FOOT_KEY)), exist_ok=True)
    path = os.path.join(out, HALL_FOOT_KEY)
    sheet.save(path, optimize=True)
    preview = load(hall_png)
    preview.alpha_composite(sheet, tuple(record['at']))
    preview.save(os.path.join(out, 'hall-preview.png'))
    x0, y0 = record['at']
    w, h = record['size']
    preview.crop((x0 - 40, y0, x0 + w + 40, y0 + h + 20)).resize(((w + 80) * 4, (h + 20) * 4), Image.Resampling.NEAREST).save(
        os.path.join(out, 'hall-preview-alcove-4x.png'))
    plan = {
        'what': "doc 87 §3.5.4's stairs' foot in the guild hall's ladder alcove (G-3, #6236)",
        'folder': 'https://assets.tahatime.com/',
        'tools': {'python': platform.python_version(), 'pillow': PIL.__version__, 'numpy': np.__version__},
        'inputs': {'hall': sha256(hall_png), 'sources/p01p03a.png': sha256(os.path.join(src, 'p01p03a.png'))},
        'new': [HALL_FOOT_KEY],
        'sha256': {HALL_FOOT_KEY: sha256(path)},
        # A PNG's bytes depend on the zlib that wrote it; its pixels do not. A re-run on another box
        # checks against this one.
        'pixels_sha256': hashlib.sha256(np.array(sheet.convert('RGBA')).tobytes()).hexdigest(),
        'upload': [{'put': HALL_FOOT_KEY, 'why': 'new key; then flip GUILD_HALL_STAIR_FOOT.shipped'}],
        **record,
    }
    with open(os.path.join(out, 'publish.json'), 'w', encoding='utf-8') as f:
        json.dump(plan, f, indent=1)
        f.write('\n')
    return plan


DARK = {(0x20, 0x20, 0x20), (0, 0, 0), (0x40, 0x30, 0x20), (0x48, 0x38, 0x30)}
OUTLINE = DARK | {(0x68, 0x58, 0x40)}         # TownBase's bricks outline in #685840


def audit(v5: str, folder: str) -> dict:
    rep: dict = {'concept': os.path.basename(folder.rstrip('/')), 'problems': []}
    old = np.array(compose(v5).convert('RGB')).astype(int)
    new = np.array(compose(folder).convert('RGB')).astype(int)
    changed = np.abs(new - old).sum(2) > 0
    ys, xs = np.nonzero(changed)
    rep['changed_px'] = int(changed.sum())
    palette = set(c[:3] for _, c in load(base_path(v5)).getcolors(1 << 24) if c[3])
    for root, _, files in os.walk(v5):
        for f in files:
            if f.endswith('.png') and os.path.basename(root) in ('objects', 'windows', 'plants'):
                palette.update(c[:3] for _, c in load(os.path.join(root, f)).getcolors(1 << 24) if c[3])
    outside: dict = {}
    for y, x in zip(ys, xs):
        col = tuple(int(v) for v in new[y, x])
        if col not in palette:
            outside[col] = outside.get(col, 0) + 1
    rep['palette'] = {'v5_colors': len(palette), 'outside': {'#%02x%02x%02x' % k: v for k, v in outside.items()}}
    if outside:
        rep['problems'].append(f'{sum(outside.values())} px in {len(outside)} colors outside v5')
    with open(os.path.join(folder, 'pieces.json'), encoding='utf-8') as f:
        pieces = json.load(f)
    for p in pieces:
        x0, y0, x1, y1 = p['rect']
        if p['kind'] == 'ground':
            p['on_grid'] = (x0 - 4) % 8 == 0 and y0 % 8 == 0 and (x1 - x0) % 8 == 0 and (y1 - y0) % 8 == 0
            if not p['on_grid']:
                rep['problems'].append(f"{p['name']} off the 8 px tile grid: {p['rect']}")
    rep['pieces'] = pieces
    with open(os.path.join(folder, 'square-v5.json'), encoding='utf-8') as f:
        d = json.load(f)
    clips = []
    for o in d['objects']:
        mine, theirs = os.path.join(folder, o['sheet']), os.path.join(v5, o['sheet'])
        if os.path.exists(theirs) and open(mine, 'rb').read() == open(theirs, 'rb').read():
            continue
        a = np.array(load(mine))
        for side, row in (('top', a[0]), ('left', a[:, 0]), ('right', a[:, -1])):
            bad = [i for i, px in enumerate(row) if px[3] and tuple(px[:3]) not in OUTLINE]
            if bad:
                clips.append({'sheet': o['sheet'], 'edge': side, 'px': len(bad)})
    rep['clipped'] = clips
    if clips:
        rep['problems'].append(f'{len(clips)} sheet edge(s) with art on them')
    light = lambda c: c[0] * .299 + c[1] * .587 + c[2] * .114 > 150
    inside = lambda r, x, y: r[0] <= x < r[2] and r[1] <= y < r[3]
    seams, deliberate = [], []
    edge_rects = [e for p in pieces for e in p.get('edges', [])]
    def note(found, x, y):
        (deliberate if any(inside(e, x, y) for e in edge_rects) else seams).append(found)
    for p in pieces:
        x0, y0, x1, y1 = p['rect']
        for q in pieces:
            if q is p:
                continue
            for y in (y0, y1):
                xs_ = [x for x in range(x0, x1) if inside(q['rect'], x, y if y == y1 else y - 1)]
                for yy in (y - 1, y):
                    run = 0
                    for x in xs_:
                        run = run + 1 if tuple(new[yy, x]) in DARK and light(new[yy - 1, x]) and light(new[yy + 1, x]) else 0
                        if run == 3:
                            note({'join': f"{p['name']}/{q['name']}", 'at': f'y={yy}', 'from_x': x - 2}, x, yy)
            for x in (x0, x1):
                ys_ = [y for y in range(y0, y1) if inside(q['rect'], x if x == x1 else x - 1, y)]
                for xx in (x - 1, x):
                    run = 0
                    for y in ys_:
                        run = run + 1 if tuple(new[y, xx]) in DARK and light(new[y, xx - 1]) and light(new[y, xx + 1]) else 0
                        if run == 3:
                            note({'join': f"{p['name']}/{q['name']}", 'at': f'x={xx}', 'from_y': y - 2}, xx, y)
    rep['seams'] = seams
    rep['drop_edges'] = deliberate
    if seams:
        rep['problems'].append(f'{len(seams)} dark seam run(s) on joins')
    return rep


def main(argv: list[str]) -> int:
    if len(argv) == 5 and argv[1] == 'build':
        for variant in ('H1', 'H2'):
            concept_hole(argv[2], argv[3], os.path.join(argv[4], variant), variant)
        print('built', os.path.join(argv[4], 'H1'), os.path.join(argv[4], 'H2'))
        return 0
    if len(argv) == 5 and argv[1] == 'ship':
        plan = ship(argv[2], argv[3], argv[4])
        print(json.dumps({k: plan[k] for k in ('new', 'replaced', 'upload', 'collider_added', 'removed_plants', 'contract_fnv')}, indent=1))
        return 0
    if len(argv) == 5 and argv[1] == 'hall':
        plan = ship_hall(argv[2], argv[3], argv[4])
        print(json.dumps({k: plan[k] for k in ('new', 'sha256', 'at', 'size', 'changed_px')}, indent=1))
        return 0
    if len(argv) == 4 and argv[1] == 'audit':
        rep = audit(argv[2], argv[3])
        print(json.dumps(rep, indent=1))
        return 1 if rep['problems'] else 0
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
