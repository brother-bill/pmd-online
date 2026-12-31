#!/usr/bin/env python3
"""Pack the Landing's art for the game, and write what the game reads about it.

    python3 scripts/landing-v2/pack.py <art folder> <out folder>

`<art folder>` is the painter's delivery (`layout.json`, `ground.png`,
`sprites/`, `water/`); it is not in this repository. `<out folder>` gets the
files that go on the CDN under `feature/landing/v2/`. In the repository it
writes, from the same layout:

  public/maps/south.json                                        the map
  src/app/features/town/scenes/district/landing-art.generated.ts  the sprites
  docs/reference/landing-v2/upload-allowlist.json               the upload list

Nothing is resampled or recolored. The sea's data pictures are lossless WebP,
cut to the sea's rows and to the pixels the formula can reach.
"""
import hashlib
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

ART, OUT = sys.argv[1], sys.argv[2]
APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
CDN = 'feature/landing/v2'
LAYOUT = json.load(open(os.path.join(ART, 'layout.json')))
W, H = LAYOUT['size']
ATLAS_WIDTH = 1536
GAP = 2
# The sea's rows: every pixel the water's formula can change is at or under this one.
SEA_Y = 256
SEA_H = H - SEA_Y
WALKER_FEET = 16
DIRS = {'down': 0, 'down-left': 1, 'left': 2, 'up-left': 3, 'up': 4, 'up-right': 5, 'right': 6, 'down-right': 7}
# The old map's `dir` numbers are PMDO's Dir8: down first, clockwise as seen on screen.


def art(name, mode='RGBA'):
    return Image.open(os.path.join(ART, name)).convert(mode)


def write(name, image, **options):
    os.makedirs(OUT, exist_ok=True)
    image.save(os.path.join(OUT, name), **options)


# ── the atlas ──
# The lantern wall has its own art (`feature/lantern-wall/crescent.png`).
objects = [o for o in LAYOUT['objects'] if o['kind'] != 'moon']
files = sorted({o['file'] for o in objects} | {o['file'] for o in LAYOUT['overWater']})
sheets = {f: art(f) for f in files}
frame_of = {o['file']: (o['w'], o['h'], o.get('frames', 1)) for o in objects + LAYOUT['overWater']}
# A strip wider than the atlas is laid out in rows of whole frames.
cells = {}
for f in files:
    w, h, n = frame_of[f]
    per_row = min(n, (ATLAS_WIDTH - 2 * GAP) // w)
    rows = -(-n // per_row)
    block = Image.new('RGBA', (per_row * w, rows * h))
    for i in range(n):
        block.paste(sheets[f].crop((i * w, 0, i * w + w, h)), (i % per_row * w, i // per_row * h))
    cells[f] = (block, per_row)
x = y = GAP
shelf = 0
place = {}
for f in sorted(files, key=lambda f: (-cells[f][0].height, f)):
    block = cells[f][0]
    if x + block.width + GAP > ATLAS_WIDTH:
        x, y, shelf = GAP, y + shelf + GAP, 0
    place[f] = (x, y)
    x += block.width + GAP
    shelf = max(shelf, block.height)
atlas = Image.new('RGBA', (ATLAS_WIDTH, y + shelf + GAP))
for f, at in place.items():
    atlas.paste(cells[f][0], at)
write('sprites.png', atlas, optimize=True)
write('ground.png', art(LAYOUT['ground'], 'RGB'), optimize=True)

# ── the sea ──
data = {n: np.array(art(f'water/{n}.png', 'RGB')) for n in ('shore', 'depth', 'crest', 'noise-a', 'noise-b', 'ripple-a', 'ripple-b')}
shore = data['shore'].astype(np.float32)
distance = (shore[..., 0] * 256 + shore[..., 1]) / 128 - 64
reached = distance > -30
assert np.nonzero(reached.any(1))[0][0] >= SEA_Y - 24, 'the sea starts above its rows'
swash = distance > -24
assert not swash[:SEA_Y].any(), 'the sea starts above its rows'
# What stands over the water, still: the pier, the island, the rocks, the posts and the lamps.
cover = np.zeros((H, W), bool)
for o in LAYOUT['overWater'] + objects:
    if o.get('kind') == 'palm':
        continue
    alpha = np.array(sheets[o['file']].crop((0, 0, o['w'], o['h'])))[..., 3] > 0
    x0, y0 = max(0, o['x']), max(0, o['y'])
    x1, y1 = min(W, o['x'] + o['w']), min(H, o['y'] + o['h'])
    cover[y0:y1, x0:x1] |= alpha[y0 - o['y']:y1 - o['y'], x0 - o['x']:x1 - o['x']]
open_sea = (distance > 0) & ~cover


def stack(names):
    """The pictures one under the other, first at the top: one request, one texture."""
    out = []
    for n in names:
        px = data[n].copy()
        px[~reached] = 0
        out.append(px[SEA_Y:])
    return Image.fromarray(np.concatenate(out))


data['ripple-b'][..., 2] = np.where(cover, 0, 255)  # its moving edge is the shader's to find
write('sea.webp', stack(['shore', 'depth', 'crest', 'noise-a', 'noise-b']), lossless=True, quality=100, method=6, exact=True)
write('sea-night.webp', stack(['ripple-a', 'ripple-b']), lossless=True, quality=100, method=6, exact=True)
mask = np.zeros((SEA_H, W, 4), np.uint8)
mask[open_sea[SEA_Y:]] = 255
write('sea-mask.png', Image.fromarray(mask), optimize=True)
fallback = LAYOUT['water']['fallback']
shutil.copyfile(os.path.join(ART, fallback['file']), os.path.join(OUT, 'sea-frames.png'))

# ── the map ──
# The same ground as the layout's own rectangles: their union, cut again into few.
solid = np.zeros((H, W), bool)
for c in LAYOUT['colliders']:
    if c['kind'] == 'moon':
        continue  # the lantern wall brings its own foot when it stands
    solid[max(0, c['y']):max(0, c['y'] + c['h']), max(0, c['x']):max(0, c['x'] + c['w'])] = True


def rectangles(grid):
    left = grid.copy()
    out = []
    while left.any():
        best = (0, 0, 0, 0, 0)
        heights = np.zeros(W + 1, int)
        for row in range(H):
            heights[:W] = np.where(left[row], heights[:W] + 1, 0)
            pile = []
            for col in range(W + 1):
                start = col
                while pile and pile[-1][1] >= heights[col]:
                    start, tall = pile.pop()
                    if tall * (col - start) > best[0]:
                        best = (tall * (col - start), start, row - tall + 1, col - start, tall)
                if heights[col]:
                    pile.append((start, heights[col]))
        _, rx, ry, rw, rh = best
        left[ry:ry + rh, rx:rx + rw] = False
        out.append((int(rx), int(ry), int(rw), int(rh)))
    return sorted(out, key=lambda r: (r[1], r[0]))


rects = rectangles(solid)
again = np.zeros((H, W), bool)
for rx, ry, rw, rh in rects:
    again[ry:ry + rh, rx:rx + rw] = True
assert (again == solid).all()

next_id = [0]


def obj(name, x, y, w=None, h=None, **props):
    next_id[0] += 1
    out = {'id': next_id[0], 'name': name, 'x': x, 'y': y}
    out.update({'point': True} if w is None else {'width': w, 'height': h})
    out.update({'rotation': 0, 'visible': True})
    if props:
        out['properties'] = [{'name': k, 'type': 'int' if isinstance(v, int) else 'string', 'value': v} for k, v in props.items()]
    return out


def group(i, name, objects_):
    return {'type': 'objectgroup', 'id': i, 'name': name, 'visible': True, 'opacity': 1, 'x': 0, 'y': 0, 'objects': objects_}


body = lambda p: (p['x'], p['y'] - WALKER_FEET)  # a body's `y` is its feet less the walker's 16 px
stations, spawn, exits = LAYOUT['stations'], LAYOUT['spawn'], LAYOUT['exits']
north = exits['north']
points = [
    obj('courier', *body(stations['courier'])),
    obj('spring', *body(stations['spring'])),
    obj('pond', *body(stations['pond'])),
    obj('entrance_north', *body(spawn['north']), dir=0),
    obj('entrance_ferry', *body(spawn['ferry']), dir=4),
    # The old map's names, which a player's story may stand somebody at (map-stage-anchors.ts):
    # each at what stands for it here.
    obj('sign', 520, 200), obj('assembly', 400, 250), obj('storage', 420, 290),
    obj('west_logpile', 130, 190), obj('east_logpile', 640, 320),
    obj('statue_center', 480, 320), obj('statue_left', 380, 350), obj('statue_right', 580, 350),
    obj('ferry', 622, 602), obj('entrance_center', 480, 250), obj('entrance_east', 690, 430), obj('entrance_west', 90, 280),
]
townsfolk = [
    obj(r['id'], *body(r), species=r['species'], form=0, dir=DIRS[r['dir']],
        **({'anim': r['anim']} if r['anim'] != 'Idle' else {}),
        # It sleeps on top of the log pile: over the logs, whose foot is on row 186.
        **({'sortY': 187} if r['id'] == 'Noctowl' else {}))
    for r in LAYOUT['residents']
]
south = {
    'type': 'map', 'version': '1.10', 'tiledversion': '1.10.2', 'orientation': 'orthogonal', 'renderorder': 'right-down',
    'width': W // 16, 'height': H // 16, 'tilewidth': 16, 'tileheight': 16, 'infinite': False, 'nextlayerid': 6,
    'tilesets': [], 'properties': [{'name': 'source', 'type': 'string', 'value': 'scripts/landing-v2/pack.py'}],
    'layers': [
        {'type': 'imagelayer', 'id': 1, 'name': 'Below Player', 'image': f'{CDN}/ground.png', 'x': 0, 'y': 0, 'visible': True, 'opacity': 1},
        group(2, 'obstacles', [obj('', *r) for r in rects]),
        group(3, 'Exits', [obj('north_exit', north['x'], north['y'], north['w'], north['h'])]),
        group(4, 'Stations', points),
        group(5, 'NPCs', townsfolk),
    ],
}
south['nextobjectid'] = next_id[0] + 1
with open(os.path.join(APP, 'public/maps/south.json'), 'w') as fh:
    json.dump(south, fh, indent=1)
    fh.write('\n')

# ── what the scene places ──
names = {f: os.path.splitext(os.path.basename(f))[0] for f in files}
lines = []
for f in files:
    w, h, n = frame_of[f]
    fx, fy = place[f]
    lines.append(f"    '{names[f]}': [{fx}, {fy}, {w}, {h}, {n}, {cells[f][1]}],")
rows = []
for o in objects:
    row = {'id': o['id'], 'kind': o['kind'], 'art': names[o['file']], 'x': o['x'], 'y': o['y'], 'footY': int(o['footY'])}
    if 'pivotY' in o:
        row['pivotY'] = o['pivotY']
        row['seed'] = o['sway']['seed']
    if 'flame' in o:
        row['flameMs'] = o['flame']['frameMs']
        row['flameFrom'] = o['flame']['offset']
    rows.append('    { ' + ', '.join(f"{k}: {json.dumps(v) if not isinstance(v, str) else chr(39) + v + chr(39)}" for k, v in row.items()) + ' },')
# The beach's edge: where the open sea begins, going up each 16th column from the map's foot
# (the water behind the island is not it).
edge = [int(H - np.argmin(np.append(distance[::-1, x] > 4, False))) for x in range(0, W, 16)]
generated = f"""// Generated by scripts/landing-v2/pack.py from the Landing's layout. Do not edit.

/** A thing that stands on the Landing: its art's top-left corner, and the row its foot is on. */
export interface LandingObject {{
    readonly id: string;
    readonly kind: 'tree' | 'bush' | 'flower' | 'tuft' | 'palm' | 'lamp' | 'lantern' | 'rock' | 'ruin' | 'prop';
    readonly art: LandingArt;
    readonly x: number;
    readonly y: number;
    readonly footY: number;
    /** A plant's still foot row, in its art's px, and its own sway. */
    readonly pivotY?: number;
    readonly seed?: number;
    /** A flame: how long each frame shows, and the one it starts on. */
    readonly flameMs?: number;
    readonly flameFrom?: number;
}}

/** Each picture in `sprites.png`: x, y, frame width, frame height, frames, frames in a row. */
export const LANDING_FRAMES = {{
{chr(10).join(lines)}
}} as const;
export type LandingArt = keyof typeof LANDING_FRAMES;

/** Flat on the sea, in this order: the pier, and the spring's island. */
export const LANDING_OVER_WATER: readonly {{ readonly art: LandingArt; readonly x: number; readonly y: number }}[] = [
{chr(10).join(f"    {{ art: '{names[o['file']]}', x: {o['x']}, y: {o['y']} }}," for o in LAYOUT['overWater'])}
];

export const LANDING_OBJECTS: readonly LandingObject[] = [
{chr(10).join(rows)}
];

/** The first row of open water under the beach, every 16 px across. */
export const LANDING_WATERLINE: readonly number[] = {json.dumps(edge)};
"""
with open(os.path.join(APP, 'src/app/features/town/scenes/district/landing-art.generated.ts'), 'w') as fh:
    fh.write(generated)

# ── the upload list ──
listed = []
for name in ('ground.png', 'sprites.png', 'sea.webp', 'sea-night.webp', 'sea-mask.png', 'sea-frames.png'):
    raw = open(os.path.join(OUT, name), 'rb').read()
    size = Image.open(os.path.join(OUT, name)).size
    listed.append({'key': f'{CDN}/{name}', 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(), 'width': size[0], 'height': size[1]})
folder = os.path.join(APP, 'docs/reference/landing-v2')
os.makedirs(folder, exist_ok=True)
listing = os.path.join(folder, 'upload-allowlist.json')
# The beach's two sounds are on the same list; they are not made here.
if os.path.exists(listing):
    listed += [row for row in json.load(open(listing)) if row['key'].startswith('sound/')]
with open(listing, 'w') as fh:
    json.dump(listed, fh, indent=4)
    fh.write('\n')
print(f'{len(rects)} rectangles, atlas {atlas.size}, first sea row {np.nonzero(reached.any(1))[0][0]}')
for row in listed:
    print(row['key'], row['bytes'])
