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
    img = load(os.path.join(folder, 'base.png'))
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
        self.base = load(os.path.join(out, 'base.png'))
        self.pieces: list[dict] = []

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
        self.base.save(os.path.join(self.out, 'base.png'))
        x0, y0, x1, y1 = region
        def on_it(p):
            w, h = load(os.path.join(self.out, p['sheet'])).size
            return p['x'] < x1 and p['x'] + w > x0 and p['y'] < y1 and p['y'] + h > y0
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
    carpet = load(os.path.join(v5, 'base.png'))
    out = Image.new('RGBA', (27, 50), (0, 0, 0, 0))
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


def concept_hole(v5: str, src: str, out: str, variant: str = 'H1') -> None:
    """The guild's stairwell east of Ampharos's shop, modeled on PMD's down-stairs and EoS's cave
    mouths (owner 2026-12-15): five EoS steps going down away from the player, each narrower and a
    hard band darker, between rock side walls that show more the deeper the step, into a black
    arch. H1's rim is the square's own sand-pad edging, H2's the square's grass blades hanging over
    the earth. Two lanterns over the opening (station lights); the banner at the north-east."""
    c = Concept(v5, out)
    canyon = load(os.path.join(src, 'CanyonCamp.png'))
    v5base = load(os.path.join(v5, 'base.png'))
    x0, x1, y0, y1, cx, n = (HOLE[k] for k in ('x0', 'x1', 'y0', 'y1', 'cx', 'steps'))
    px = np.array(c.base)
    col = lambda h: np.array([*rgb(h), 255], np.uint8)
    steps_top = y1 - 8 * n
    widths = [48 - 6 * k for k in range(n)]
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
    c.add_object('guild-portal-banner', banner_sheet(v5), bx, by, by + 49)
    c.record('object', 'banner', (bx, by, bx + 27, by + 50), 'v5 lamp post, carpet and lantern, cleaned in pixelart_workbench')
    c.finish(region=(x0 - 12, y0 - 12, x1 + 12, y1 + 12))


DARK = {(0x20, 0x20, 0x20), (0, 0, 0), (0x40, 0x30, 0x20), (0x48, 0x38, 0x30)}
OUTLINE = DARK | {(0x68, 0x58, 0x40)}         # TownBase's bricks outline in #685840


def audit(v5: str, folder: str) -> dict:
    rep: dict = {'concept': os.path.basename(folder.rstrip('/')), 'problems': []}
    old = np.array(compose(v5).convert('RGB')).astype(int)
    new = np.array(compose(folder).convert('RGB')).astype(int)
    changed = np.abs(new - old).sum(2) > 0
    ys, xs = np.nonzero(changed)
    rep['changed_px'] = int(changed.sum())
    palette = set()
    for root, _, files in os.walk(v5):
        for f in files:
            if f.endswith('.png') and os.path.basename(root) in ('objects', 'windows', 'plants') or f == 'base.png':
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
    if len(argv) == 4 and argv[1] == 'audit':
        rep = audit(argv[2], argv[3])
        print(json.dumps(rep, indent=1))
        return 1 if rep['problems'] else 0
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
