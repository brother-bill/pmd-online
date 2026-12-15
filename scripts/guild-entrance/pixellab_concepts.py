"""
The guild entrance's three concepts (doc 87 §3.5, ticket G-2), painted by
PixelLab INTO a crop of the real square (owner 2026-12-14, #6763: "generate
into a crop of the real square so palette, outline and scale match. No
script-drawn art"). This script draws nothing. It does the layer work around
the generator:

    prep    <v5-export> <work>
        The 256x256 crop of the composed v5 square that PixelLab paints into
        (`<id>-src.png`), with Xatu's counter, columns and carpet gone and the
        concept's reused lamp posts (the square's own sheet) standing, the
        mask of the site (`<id>-mask.png`, white = paint) and the 512x492
        context around it (`<id>-ctx.png`, the crop at (128, 128)). Also
        `<id>-litmask.png`, the night pass's mask over what lights up.

    export  <v5-export> <work> <out>
        One whole v5 export per concept in `<out>/<id>/`, from PixelLab's
        results in `<work>`: `<id>-day.png` (the inpaint) and `<id>-lit.png`
        (the night pass, changes only). Every pixel the inpaint changed goes
        into the ground (`base.png`) and into any object sheet that covers it
        (`dome-body` where the dome stands), so the square composes back to
        the result; a window over a changed pixel stops lighting it, and a
        plant on one goes. The reused posts become objects and lamps, and the
        night pass becomes lit windows, holding only the pixels it made
        brighter. `stations.appraisal` moves off the hole. Then cut each
        atlas: `python3 -I scripts/square_v5_atlas.py <out>/<id>`.

    boards  <work> <out> [<exports>]
        The doc's boards, `concept-<id>-board-<day|night>.png`: only what
        PixelLab painted (the mask, less the reused posts), on the square's
        own grass color, at 4x; at night the board at a flat 45% with the lit
        windows of `<exports>/<id>/` (export's output) over it.

`<v5-export>` is a local copy of the CDN's `feature/hub-world/square-v5/`
with every sheet unpacked from its atlas. The PixelLab jobs (prompts, seeds,
job ids, the picks and the rejects) are recorded in
`docs/design/87-guild-redesign/entrance/pixellab-provenance.json`.
`scripts/capture-guild-entrance-2d.cjs` loads the exports into the game.

Needs Pillow and NumPy. Run it with `python3 -I`.
"""

from __future__ import annotations

import json
import os
import shutil
import sys

import numpy as np
from PIL import Image, ImageDraw

#: The crop PixelLab paints into, and the context it is shown (square px).
CROP = (560, 340, 816, 596)
CONTEXT = (432, 212, 944, 704)
#: Xatu's counter, its two brick columns (his carpet is in the ground).
XATU = ('dome-counter', 'dome-fence-l', 'dome-fence-r')
#: The square's own lamp post, reused as it is; its lantern faces east.
LAMP_SHEET = 'objects/lamp-e-guild-s-824-393.png'
#: The site on the boards (square px).
BOARD = (584, 400, 716, 564)
#: A night-pass pixel is lit when it is this much brighter (luma, 0-255) than by day.
LIT_STEP = 12
#: Xatu's spot off the hole, on the grass west of the site (doc 87 §3.5.6).
XATU_SPOT = {'x': 566, 'y': 498}

#: Per concept: the reused posts (`w`: lantern faces east, `e`: mirrored),
#: the mask (square rects), the night mask, the lit windows, and rects whose
#: original pixels are kept (C's arch half-erased the dome's hanging lantern).
CONCEPTS: dict[str, dict] = {
    'A': {
        'lamps': [('w', 590, 486), ('e', 683, 486)],
        'rects': [(598, 464, 702, 542), (628, 440, 672, 472), (634, 414, 666, 442)],
        'lit': [{'id': 'guild-door', 'building': 'dome-body', 'rect': (632, 440, 668, 472), 'light': (650, 460), 'radius': 64}],
        'restore': [],
    },
    'B': {
        'lamps': [('w', 592, 506), ('e', 681, 506)],
        'rects': [(594, 462, 706, 560)],
        'lit': [
            {'id': 'guild-newel-w', 'building': '', 'rect': (612, 464, 624, 484), 'light': (618, 470), 'radius': 32, 'footY': 484},
            {'id': 'guild-newel-e', 'building': '', 'rect': (668, 464, 680, 484), 'light': (674, 470), 'radius': 32, 'footY': 484},
            # The stair's black foot stays dark: only steps lighter than luma 70 by day light up.
            {'id': 'guild-stair-glow', 'building': '', 'rect': (624, 508, 668, 552), 'light': (646, 536), 'radius': 72, 'footY': 508, 'minDayLuma': 70},
        ],
        'restore': [],
    },
    'C': {
        'lamps': [],
        'rects': [(590, 410, 710, 560)],
        'lit': [
            {'id': 'guild-arch-lamp', 'building': '', 'rect': (640, 404, 660, 424), 'light': (650, 414), 'radius': 96, 'footY': 483},
            {'id': 'guild-footlights', 'building': '', 'rect': (624, 436, 672, 504), 'light': (648, 480), 'radius': 64, 'footY': 473},
        ],
        'restore': [(594, 426, 609, 460)],
    },
}


def luma(a: np.ndarray) -> np.ndarray:
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114


def contract(folder: str) -> dict:
    with open(os.path.join(folder, 'square-v5.json'), encoding='utf-8') as f:
        return json.load(f)


def sheet(folder: str, path: str) -> Image.Image:
    return Image.open(os.path.join(folder, path)).convert('RGBA')


def lamp_posts(v5: str, cid: str) -> list[tuple[str, Image.Image, int, int]]:
    east = sheet(v5, LAMP_SHEET)
    return [(side, east if side == 'w' else east.transpose(Image.Transpose.FLIP_LEFT_RIGHT), x, y)
            for side, x, y in CONCEPTS[cid]['lamps']]


def compose(folder: str, skip=(), extra=()) -> Image.Image:
    """The square as the game sorts it: the ground, then objects and plants by footY (objects first on a tie)."""
    d = contract(folder)
    img = sheet(folder, d['layers']['base'])
    items = [(o['footY'], 0, i, sheet(folder, o['sheet']), o['x'], o['y']) for i, o in enumerate(d['objects']) if o['id'] not in skip]
    items += [(p['footY'], 1, i, sheet(folder, p['sheet']), p['x'], p['y']) for i, p in enumerate(d['plants'])]
    items += [(y + im.height, 0, 1000 + i, im, x, y) for i, (im, x, y) in enumerate(extra)]
    for *_, im, x, y in sorted(items, key=lambda t: t[:3]):
        img.alpha_composite(im, (x, y))
    return img


def rect_mask(rects, origin) -> Image.Image:
    m = Image.new('L', (CROP[2] - CROP[0], CROP[3] - CROP[1]), 0)
    draw = ImageDraw.Draw(m)
    for x0, y0, x1, y1 in rects:
        draw.rectangle((x0 - origin[0], y0 - origin[1], x1 - origin[0] - 1, y1 - origin[1] - 1), fill=255)
    return m


def prep(v5: str, work: str) -> None:
    os.makedirs(work, exist_ok=True)
    for cid, c in CONCEPTS.items():
        posts = lamp_posts(v5, cid)
        full = compose(v5, XATU, [(im, x, y) for _, im, x, y in posts])
        full.crop(CROP).convert('RGB').save(f'{work}/{cid}-src.png')
        full.crop(CONTEXT).convert('RGB').save(f'{work}/{cid}-ctx.png')
        m = rect_mask(c['rects'], CROP)
        for _, im, x, y in posts:  # the reused posts are kept, never repainted
            m.paste(0, (x - CROP[0], y - CROP[1]), im.split()[3].point(lambda v: 255 if v else 0))
        m.convert('RGB').save(f'{work}/{cid}-mask.png')
        rect_mask([w['rect'] for w in c['lit']], CROP).convert('RGB').save(f'{work}/{cid}-litmask.png')
        print(cid, 'prepared')


def changed_pixels(work: str, cid: str):
    src = np.asarray(Image.open(f'{work}/{cid}-src.png').convert('RGB')).astype(int)
    day = np.asarray(Image.open(f'{work}/{cid}-day.png').convert('RGB')).astype(int)
    mask = np.asarray(Image.open(f'{work}/{cid}-mask.png').convert('L')) > 127
    changed = mask & (np.abs(day - src).sum(2) > 0)
    for x0, y0, x1, y1 in CONCEPTS[cid]['restore']:
        changed[y0 - CROP[1]:y1 - CROP[1], x0 - CROP[0]:x1 - CROP[0]] = False
    return day, mask, changed


def export(v5: str, work: str, out: str) -> None:
    ox, oy = CROP[0], CROP[1]
    for cid, c in CONCEPTS.items():
        folder = os.path.join(out, cid)
        shutil.rmtree(folder, ignore_errors=True)
        shutil.copytree(v5, folder, ignore=shutil.ignore_patterns('atlas'))
        d = contract(folder)
        day, _, changed = changed_pixels(work, cid)
        ys, xs = np.nonzero(changed)
        d['objects'] = [o for o in d['objects'] if o['id'] not in XATU]

        def write_into(path: str, left: int, top: int, *, opaque_only: bool) -> int:
            px = np.array(sheet(folder, path))
            h, w = px.shape[:2]
            n = 0
            for y, x in zip(ys, xs):
                sx, sy = x + ox - left, y + oy - top
                if 0 <= sx < w and 0 <= sy < h and (px[sy, sx, 3] or not opaque_only):
                    px[sy, sx, :3] = day[y, x]
                    px[sy, sx, 3] = 255
                    n += 1
            Image.fromarray(px).save(os.path.join(folder, path))
            return n

        write_into(d['layers']['base'], 0, 0, opaque_only=False)
        for o in d['objects']:
            n = write_into(o['sheet'], o['x'], o['y'], opaque_only=True)
            if n:
                print(cid, 'object', o['id'], 'took', n, 'px')
        for w_ in d['windows']:
            px = np.array(sheet(folder, w_['sheet']))
            h, w = px.shape[:2]
            hits = [(y + oy - w_['y'], x + ox - w_['x']) for y, x in zip(ys, xs)]
            hits = [(sy, sx) for sy, sx in hits if 0 <= sx < w and 0 <= sy < h and px[sy, sx, 3]]
            for sy, sx in hits:
                px[sy, sx, 3] = 0
            if hits:
                Image.fromarray(px).save(os.path.join(folder, w_['sheet']))
                print(cid, 'window', w_['id'], 'stops lighting', len(hits), 'px')
        keep = []
        for p in d['plants']:
            w, h = sheet(folder, p['sheet']).size
            area = changed[max(0, p['y'] - oy):max(0, p['y'] + h - oy), max(0, p['x'] - ox):max(0, p['x'] + w - ox)]
            if area.size and area.any():
                print(cid, 'plant', p['id'], 'removed')
            else:
                keep.append(p)
        d['plants'] = keep

        for side, im, x, y in lamp_posts(v5, cid):
            lid = f'guild-entrance-{side}'
            path = f'objects/lamp-{lid}.png'
            im.save(os.path.join(folder, path))
            d['objects'].append({'id': f'lamp-{lid}', 'kind': 'lamp', 'sheet': path, 'x': x, 'y': y, 'footY': y + 49})
            # The lantern's light, where the square's own row puts it (`e-guild-s`: the post at 812, its light at 833.5).
            lx = x + 21.5 if side == 'w' else x + 5.5
            d['lamps'].append({'id': lid, 'x': x + 13.5, 'y': y + 54, 'light': [lx, y + 22], 'radius': 54, 'color': '#ffc070'})

        lit = np.asarray(Image.open(f'{work}/{cid}-lit.png').convert('RGBA')).astype(int)
        brighter = (lit[..., 3] > 0) & (luma(lit[..., :3]) > luma(day) + LIT_STEP)
        for wdef in c['lit']:
            x0, y0, x1, y1 = wdef['rect']
            region = (slice(y0 - oy, y1 - oy), slice(x0 - ox, x1 - ox))
            keep_px = brighter[region] & (luma(day)[region] >= wdef.get('minDayLuma', 0))
            px = np.zeros((y1 - y0, x1 - x0, 4), np.uint8)
            px[..., :3] = lit[region][..., :3]
            px[..., 3] = np.where(keep_px, 255, 0)
            path = f"windows/{wdef['id']}.png"
            Image.fromarray(px).save(os.path.join(folder, path))
            row = {'id': wdef['id'], 'building': wdef['building'], 'sheet': path, 'x': x0, 'y': y0,
                   'color': '#f8b860', 'light': list(wdef['light']), 'radius': wdef['radius']}
            if 'footY' in wdef:
                row['footY'] = wdef['footY']
            d['windows'].append(row)
            print(cid, 'lit window', wdef['id'], int(keep_px.sum()), 'px')

        d['stations']['appraisal'] = dict(XATU_SPOT)
        with open(os.path.join(folder, 'square-v5.json'), 'w', encoding='utf-8') as f:
            json.dump(d, f, indent=1)
            f.write('\n')
        print(cid, 'exported to', folder)


def boards(work: str, out: str, exports: str | None = None) -> None:
    os.makedirs(out, exist_ok=True)
    for cid in CONCEPTS:
        src = np.asarray(Image.open(f'{work}/{cid}-src.png').convert('RGB'))
        day, mask, _ = changed_pixels(work, cid)
        for x0, y0, x1, y1 in CONCEPTS[cid]['restore']:
            mask[y0 - CROP[1]:y1 - CROP[1], x0 - CROP[0]:x1 - CROP[0]] = False
        colors, counts = np.unique(src.reshape(-1, 3), axis=0, return_counts=True)
        for time in ('day', 'night'):
            px = np.zeros_like(src)
            px[:] = colors[counts.argmax()]  # the square's own grass
            px[mask] = day[mask]
            if time == 'night':
                px = (px * 0.45).astype(np.uint8)
            im = Image.fromarray(px.astype(np.uint8)).convert('RGBA')
            if time == 'night' and exports:
                d = contract(os.path.join(exports, cid))
                for w in d['windows']:
                    if w['id'].startswith('guild-'):
                        im.alpha_composite(sheet(os.path.join(exports, cid), w['sheet']), (w['x'] - CROP[0], w['y'] - CROP[1]))
            b = im.crop((BOARD[0] - CROP[0], BOARD[1] - CROP[1], BOARD[2] - CROP[0], BOARD[3] - CROP[1])).convert('RGB')
            b.resize((b.width * 4, b.height * 4), Image.Resampling.NEAREST).save(f'{out}/concept-{cid}-board-{time}.png', optimize=True)
    print('boards written to', out)


def main(argv: list[str]) -> int:
    if len(argv) >= 4 and argv[1] == 'prep':
        prep(argv[2], argv[3])
    elif len(argv) >= 5 and argv[1] == 'export':
        export(argv[2], argv[3], argv[4])
    elif len(argv) >= 4 and argv[1] == 'boards':
        boards(argv[2], argv[3], argv[4] if len(argv) > 4 else None)
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
