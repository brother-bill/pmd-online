"""
The guild entrance's concepts (doc 87 §3.5, ticket G-2, #6763), built from
REAL tiles (owner 2026-12-15, after turning down the PixelLab round: "Build
the entrance from those real tiles first ... then clean every pixel by hand
with pixelart_workbench and reduce colours to the square's own palette. No
soft gradients, no airbrushed glow, no blurry edges, no noise"):

- **Square v5's own art**: its lamp post, its lantern, Xatu's carpet, his
  brick columns, the cream strip before the dome.
- **PMDO's TownBase** (`RawAsset/Tile/8x8/TownBase.png`, PMDCollab/RawAsset):
  the brick column and brick block tiles the square's columns are drawn from,
  at 1:1, on their 8 px grid.
- **Explorers of Sky's guild stair** (`feature/zone/eos/g01p01a-png-878/frame0.png`
  on the CDN): the stone stair down the guild's cliff, 64 px wide on an 8 px
  step, its 13 colors mapped onto v5's stone ramp by brightness.

Nothing is drawn here. The script cuts, places and maps colors, then replays
the hand edits made in PixelLab's pixelart_workbench (`STAIR_EDITS`,
`BANNER_EDITS`: the same `map_colors` and `patch_pixels` operations, with the
workbench's rule that one `map_colors` maps simultaneously). The night is not
painted into anything: it comes from the square's lamp system, the station
lights of `square-v5-station-lights.ts` (doc 87 §3.5.5).

    python3 -I scripts/guild-entrance/tile_concepts.py build <v5-export> <sources> <out>
        <sources> holds TownBase.png and g01p01a.png. Writes <out>/S and
        <out>/D, each a whole v5 export with `pieces.json` (what was placed
        where, from what). Cut each atlas after:
        python3 -I scripts/square_v5_atlas.py <out>/S   (and D)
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

#: Xatu's stall: the counter sheet (his columns are in it) and his two fence ids.
XATU = ('dome-counter', 'dome-fence-l', 'dome-fence-r')
#: Xatu's spot off the hole, on the grass west of the banner (doc 87 §3.5.6).
XATU_SPOT = {'x': 552, 'y': 494}
GRASS = (0xb0, 0xf0, 0x78, 255)
SAND = (0xf8, 0xf8, 0x90, 255)
BLACK = (0x20, 0x20, 0x20, 255)
#: The square's lamp post the banner is made from (the station lights' lantern sheet).
LAMP_SHEET = 'objects/lamp-w-hedge-s-208-393.png'
#: EoS guild stair colors onto v5's stone ramp (the dome-counter sheet's), by brightness rank.
EOS_TO_V5 = {
    'f7d78f': 'f8f8a8', 'e7c76f': 'f0e888', 'dfaf67': 'f8c888', 'd7a757': 'e8d088', 'cf975f': 'c89838',
    'c78747': 'c89838', 'b77747': '906830', 'af6737': '886840', '875f37': '685840', '673f5f': '483830',
    'b7676f': '906830', 'c78777': 'c89838', 'd79f7f': 'f8c888',
}
TREADS = {'#f0e888': '#f8f8a8', '#f8c888': '#f8f8a8', '#e8d088': '#f8f8a8'}
#: The stair's hand edits in pixelart_workbench (2026-12-15), in order, on the 64x48 piece.
STAIR_EDITS = [
    *[('map', (1, 8 * k, 62, 8 * k + 2), TREADS) for k in range(6)],                      # treads: EoS speckle to flat stone
    ('map', (0, 24, 63, 31), {'#f8f8a8': '#f0e888', '#f8c888': '#e8d088'}),                # step 4 one shade down
    ('map', (0, 32, 63, 39), {'#f8f8a8': '#e8d088', '#f0e888': '#e8d088', '#f8c888': '#c89838',
                              '#c89838': '#906830', '#906830': '#886840', '#886840': '#685840'}),  # step 5 two down
    ('map', (0, 40, 63, 47), {'#f8f8a8': '#c89838', '#f0e888': '#c89838', '#e8d088': '#906830', '#f8c888': '#906830',
                              '#c89838': '#685840', '#906830': '#685840', '#886840': '#483830', '#685840': '#483830'}),  # step 6
    ('map', (2, 36, 61, 36), {'#906830': '#886840', '#685840': '#886840'}),                # step 5 riser lip, one shade
    ('map', (2, 37, 61, 39), {'#906830': '#685840', '#886840': '#685840'}),                # step 5 riser body
    ('map', (2, 44, 61, 44), {'#483830': '#685840', '#906830': '#685840'}),                # step 6 riser lip
    ('map', (2, 45, 61, 47), {'#685840': '#483830', '#906830': '#483830'}),                # step 6 riser body
]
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
    items = [(o['footY'], 0, i, o) for i, o in enumerate(d['objects'])] + [(p['footY'], 1, i, p) for i, p in enumerate(d['plants'])]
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

    def record(self, kind: str, name: str, rect, source: str) -> None:
        self.pieces.append({'kind': kind, 'name': name, 'rect': list(rect), 'source': source})

    def sheet(self, path: str) -> Image.Image:
        return load(os.path.join(self.out, path))

    def save_sheet(self, path: str, img: Image.Image) -> None:
        img.save(os.path.join(self.out, path))

    def add_object(self, oid: str, img: Image.Image, x: int, y: int, foot: int) -> None:
        path = f'objects/{oid}.png'
        self.save_sheet(path, img)
        self.d['objects'].append({'id': oid, 'kind': 'building', 'sheet': path, 'x': x, 'y': y, 'footY': foot})

    def finish(self) -> None:
        self.base.save(os.path.join(self.out, 'base.png'))
        self.d['plants'] = [p for p in self.d['plants'] if not (560 <= p['x'] <= 706 and 460 <= p['y'] <= 560)]
        self.d['stations']['appraisal'] = dict(XATU_SPOT)
        with open(os.path.join(self.out, 'square-v5.json'), 'w', encoding='utf-8') as f:
            json.dump(self.d, f, indent=1)
            f.write('\n')
        with open(os.path.join(self.out, 'pieces.json'), 'w', encoding='utf-8') as f:
            json.dump(self.pieces, f, indent=1)
            f.write('\n')


def stair_piece(eos: Image.Image) -> Image.Image:
    """EoS's guild stair, six steps, on v5's ramp, with the workbench edits replayed."""
    img = remap(eos.crop((208, 328, 272, 376)), {f'#{k}': f'#{v}' for k, v in EOS_TO_V5.items()})
    for _, region, table in STAIR_EDITS:
        img = map_colors(img, region, table)
    return img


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


def concept_stair(v5: str, src: str, out: str) -> None:
    """S, the stair: an open stairwell in Xatu's enclosure."""
    c = Concept(v5, out)
    tb = load(os.path.join(src, 'TownBase.png'))
    eos = load(os.path.join(src, 'g01p01a.png'))
    c.base.paste(GRASS, (596, 468, 706, 560))                         # his carpet, strip and pad
    dome = np.array(c.sheet('objects/dome-body.png'))
    for x0 in (605 - 597, 685 - 597):                                  # his column caps, on the dome's sheet
        dome[464 - 362:472 - 362, x0 - 1:x0 + 10] = 0
    c.save_sheet('objects/dome-body.png', Image.fromarray(dome))
    strip = load(os.path.join(v5, 'base.png')).crop((636, 472, 668, 480))
    c.base.alpha_composite(strip, (620, 472))
    c.base.alpha_composite(strip, (652, 472))
    c.record('ground', 'landing', (620, 472, 684, 480), 'v5 base.png (636,472)-(668,480), twice')
    c.base.alpha_composite(stair_piece(eos), (620, 480))
    c.record('ground', 'stair', (620, 480, 684, 528), 'EoS g01p01a (208,328)-(272,376) on v5 colors, cleaned in pixelart_workbench')
    c.base.paste(BLACK, (620, 528, 684, 536))
    c.record('ground', 'tunnel', (620, 528, 684, 536), 'flat #202020, the dome door black')
    body, front = tb.crop((232, 440, 240, 448)), tb.crop((232, 456, 240, 464))
    column = Image.new('RGBA', (16, 64), (0, 0, 0, 0))
    for cx in (0, 8):
        for y in range(0, 56, 8):
            column.alpha_composite(body, (cx, y))
        column.alpha_composite(front, (cx, 56))
    for side, x in (('w', 604), ('e', 684)):
        c.add_object(f'guild-stair-wall-{side}', column, x, 472, 536)
        c.record('ground', f'wall-{side}', (x, 472, x + 16, 536), 'TownBase column: (232,440)-(240,448) bricks, (232,456)-(240,464) front')
    wall = Image.new('RGBA', (96, 16), (0, 0, 0, 0))
    for i in range(12):
        wall.alpha_composite(tb.crop((232, 472, 240, 488)), (i * 8, 0))
    c.add_object('guild-stair-foot', wall, 604, 536, 552)
    c.record('ground', 'foot-wall', (604, 536, 700, 552), 'TownBase (232,472)-(240,488) brick block, x12')
    c.d['objects'] = [o for o in c.d['objects'] if o['id'] not in XATU]
    c.add_object('guild-banner', banner_sheet(v5).transpose(Image.Transpose.FLIP_LEFT_RIGHT), 574, 470, 519)
    c.record('object', 'banner', (574, 470, 601, 520), 'v5 lamp post, carpet and lantern, cleaned in pixelart_workbench')
    c.finish()


def concept_door(v5: str, src: str, out: str) -> None:
    """D, the open door: the counter goes, Xatu's columns and carpet lead to the dome's door,
    open now, with steps going down inside."""
    c = Concept(v5, out)
    eos = load(os.path.join(src, 'g01p01a.png'))
    counter = np.array(c.sheet('objects/dome-counter.png'))
    counter[32:, 17:73] = 0                   # the counter leaves; the sheet keeps its id, so the station lights hang on
    c.save_sheet('objects/dome-counter.png', Image.fromarray(counter))
    c.base.paste(SAND, (621, 504, 676, 528))
    c.record('fill', 'stall-floor', (621, 504, 676, 528), "flat v5 sand #f8f890 where the counter stood")
    stair = stair_piece(eos)
    step = lambda i: np.array(stair.crop((0, i * 8, 64, i * 8 + 8)).transpose(Image.Transpose.FLIP_TOP_BOTTOM))
    bands = {**{y: (step(3), 460) for y in range(460, 468)}, **{y: (step(4), 452) for y in range(452, 460)},
             **{y: (step(5), 444) for y in range(444, 452)}}
    dome = np.array(c.sheet('objects/dome-body.png'))
    ox, oy = 597, 362
    for y in range(441, 468):                 # inside the arch (each row's span of black): grille out, steps in
        xs = [x for x in range(633, 666) if dome[y - oy, x - ox, 3] and tuple(dome[y - oy, x - ox, :3]) == BLACK[:3]]
        for x in range(min(xs), max(xs) + 1) if xs else ():
            if y in bands:
                s, y0 = bands[y]
                dome[y - oy, x - ox] = s[y - y0, (x - 620) % 64]
            else:
                dome[y - oy, x - ox] = BLACK
    c.save_sheet('objects/dome-body.png', Image.fromarray(dome))
    c.record('object', 'doorway', (633, 441, 666, 468), 'dome-body: grille out, three EoS steps (cleaned) each flipped, v5 black')
    c.d['windows'] = [w for w in c.d['windows'] if w['id'] != 'dome-body-door']   # the grille's glow, with the grille
    c.add_object('guild-banner', banner_sheet(v5).transpose(Image.Transpose.FLIP_LEFT_RIGHT), 574, 470, 519)
    c.record('object', 'banner', (574, 470, 601, 520), 'v5 lamp post, carpet and lantern, cleaned in pixelart_workbench')
    c.finish()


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
    seams = []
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
                            seams.append({'join': f"{p['name']}/{q['name']}", 'at': f'y={yy}', 'from_x': x - 2})
            for x in (x0, x1):
                ys_ = [y for y in range(y0, y1) if inside(q['rect'], x if x == x1 else x - 1, y)]
                for xx in (x - 1, x):
                    run = 0
                    for y in ys_:
                        run = run + 1 if tuple(new[y, xx]) in DARK and light(new[y, xx - 1]) and light(new[y, xx + 1]) else 0
                        if run == 3:
                            seams.append({'join': f"{p['name']}/{q['name']}", 'at': f'x={xx}', 'from_y': y - 2})
    rep['seams'] = seams
    if seams:
        rep['problems'].append(f'{len(seams)} dark seam run(s) on joins')
    return rep


def main(argv: list[str]) -> int:
    if len(argv) == 5 and argv[1] == 'build':
        concept_stair(argv[2], argv[3], os.path.join(argv[4], 'S'))
        concept_door(argv[2], argv[3], os.path.join(argv[4], 'D'))
        print('built', os.path.join(argv[4], 'S'), os.path.join(argv[4], 'D'))
        return 0
    if len(argv) == 4 and argv[1] == 'audit':
        rep = audit(argv[2], argv[3])
        print(json.dumps(rep, indent=1))
        return 1 if rep['problems'] else 0
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
