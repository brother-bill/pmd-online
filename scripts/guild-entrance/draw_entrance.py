"""
The guild entrance's three 2D concepts (doc 87 §3.5, ticket G-2), drawn in
square v5's own pixels: this script IS the art's source. It takes a local copy
of v5's export (the CDN's `feature/hub-world/square-v5/`, every sheet unpacked
from its atlas), and writes one modified export per concept, which the game
loads in place of the CDN's through `__pmdTestApi.useSquare('v5', base)`.
So the concepts are seen at the square's real scale and camera, sorted
against the walkers, and lit by the square's own night (its lamps and
windows), not composited by hand.

    python3 scripts/guild-entrance/draw_entrance.py <v5-export> <out-dir>

writes `<out-dir>/<A|B|C>/` (a whole export: the contract, `base.png`, every
sheet) and `<out-dir>/<A|B|C>-site.png` (the site at 1x, for the doc's art
order). Then `square_v5_atlas.py <out-dir>/<id>` cuts each one's atlas.

Every concept:
- removes Xatu's counter, its two brick columns and his carpet
  (`dome-counter`, `dome-fence-l`, `dome-fence-r`, and the base under them),
  and moves `stations.appraisal` off the hole, to the apron's west end;
- draws in the square's palette (read off the dome, its columns and the sand:
  outlines #202020 / #483830, stone #f8c888 to #685840, cream #f8f8a8,
  grass #b0f078) at one pixel a painting pixel;
- lights through the contract alone: lamps (a light pool each, on the lamp
  schedule) and windows (a sheet that switches on at dusk, with its light).

Needs Pillow. Run it with `python3 -I` (no current-directory imports).
"""

from __future__ import annotations

import copy
import json
import os
import shutil
import sys

from PIL import Image, ImageOps

# ── The square's palette ──────────────────────────────────────────────
INK = (0x20, 0x20, 0x20)
OUTLINE = (0x48, 0x38, 0x30)
BROWN = (0x40, 0x30, 0x20)
STONE_HI = (0xF8, 0xF8, 0xD0)
STONE = (0xF8, 0xC8, 0x88)
STONE_MID = (0xC8, 0xA8, 0x78)
STONE_LO = (0x90, 0x70, 0x48)
STONE_DK = (0x68, 0x58, 0x40)
CREAM = (0xF8, 0xF8, 0xA8)
CREAM_MID = (0xF0, 0xE8, 0x88)
CREAM_LO = (0xC0, 0xB8, 0x78)
GRASS = (0xB0, 0xF0, 0x78)
GRASS_EDGE = (0xA0, 0xC8, 0x48)
GRASS_DK = (0x88, 0xA0, 0x38)
GOLD = (0xC8, 0x98, 0x38)
GOLD_HI = (0xF8, 0xC8, 0x58)
NAVY = (0x24, 0x36, 0x5E)
NAVY_HI = (0x3A, 0x52, 0x86)
RED = (0xA8, 0x38, 0x30)
WOOD = (0x90, 0x68, 0x30)
WOOD_DK = (0x70, 0x58, 0x20)
GLOW = (0xF8, 0xB8, 0x60)
GLOW_HI = (0xF8, 0xF0, 0xB0)
EMBER = (0xF0, 0x98, 0x30)

# ── The site, painting px ─────────────────────────────────────────────
WALL_Y = 472
CLEAR = (598, 458, 703, 563)  # Xatu's enclosure, its columns' tops and the sand pad under it
LAMP_SHEET = 'objects/lamp-e-guild-s-824-393.png'  # 27x51, lantern hung to the right
LAMP_LIGHT = (21.5, 22)  # its flame, in the sheet
LAMP_FOOT = 49  # the post's foot row, in the sheet
XATU_TO = {'x': 586, 'y': 490}


def px(img, x, y, c):
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), (*c, 255) if len(c) == 3 else c)


def rect(img, x0, y0, x1, y1, c):
    for y in range(y0, y1):
        for x in range(x0, x1):
            px(img, x, y, c)


def hline(img, x0, x1, y, c):
    rect(img, x0, y, x1, y + 1, c)


def vline(img, x, y0, y1, c):
    rect(img, x, y0, x + 1, y1, c)


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def dark(c, t):
    """Toward the stairwell's dark (#202020)."""
    return mix(c, INK, t)


# The Lampkeepers' mark: a lamp with its flame, gold on navy. 9x11.
MARK = [
    '....o....',
    '...ooo...',
    '...ooo...',
    '....o....',
    '..ooooo..',
    '.ooooooo.',
    '.ooooooo.',
    '..ooooo..',
    '...ooo...',
    '..ooooo..',
    '.........',
]


def mark(img, x, y, ink=GOLD_HI):
    for j, row in enumerate(MARK):
        for i, ch in enumerate(row):
            if ch == 'o':
                px(img, x + i, y + j, ink)


def banner(w, h):
    """A hanging cloth with the mark, a rod on top, a swallowtail hem."""
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    rect(img, 0, 0, w, 2, WOOD)
    hline(img, 0, w, 2, BROWN)
    rect(img, 1, 3, w - 1, h - 2, NAVY)
    vline(img, 1, 3, h - 2, OUTLINE)
    vline(img, w - 2, 3, h - 2, OUTLINE)
    vline(img, 2, 3, h - 3, NAVY_HI)
    # Swallowtail: the middle of the hem cut up.
    mid = w // 2
    for i in range(1, w - 1):
        cut = max(0, 3 - abs(i - mid))
        for y in range(h - 2 - cut, h):
            px(img, i, y, (0, 0, 0, 0))
        px(img, i, h - 3 - cut, OUTLINE)
    hline(img, 2, w - 2, 4, GOLD)
    mark(img, (w - 9) // 2, 6)
    return img


def paving(img, x0, y0, x1, y1):
    """The apron: cream flags on an 8 px grid, the square's path stone."""
    rect(img, x0, y0, x1, y1, CREAM)
    for y in range(y0, y1):
        for x in range(x0, x1):
            gx, gy = (x - x0) % 8, (y - y0) % 6
            row = (y - y0) // 6
            if gy == 5 or (gx == (0 if row % 2 == 0 else 4)):
                px(img, x, y, CREAM_LO)
            elif gy == 0:
                px(img, x, y, STONE_HI)
    hline(img, x0, x1, y1 - 1, STONE_LO)
    hline(img, x0, x1, y1, OUTLINE)
    vline(img, x0, y0, y1 + 1, CREAM_LO)
    vline(img, x1 - 1, y0, y1 + 1, CREAM_LO)


def grass_fill(img, box):
    rect(img, *box, GRASS)


def stairwell(img, x0, x1, y_head, y_south, steps, rim):
    """
    Steps going down to the south, toward the viewer: each a light tread and
    a dark riser line, darker the deeper, the last ones lost under the near
    rim's lip in the dark. The side walls show as a shaded strip inside each
    rim; the rim itself is stone flags with an outline.
    """
    tread_h = (y_south - y_head) // steps
    for i in range(steps):
        t = i / (steps - 1)
        y = y_head + i * tread_h
        depth = min(1.0, 0.12 + t * 0.95)
        rect(img, x0, y, x1, y + tread_h, dark(STONE, depth))
        hline(img, x0, x1, y, dark(STONE_HI, depth))
        hline(img, x0, x1, y + tread_h - 2, dark(STONE_MID, depth))
        hline(img, x0, x1, y + tread_h - 1, dark(STONE_DK, min(1.0, depth + 0.2)))
    rect(img, x0, y_head + steps * tread_h, x1, y_south + 1, INK)
    # Inner side walls: a strip of shade either side, darker as it goes down.
    for y in range(y_head, y_south + 1):
        t = (y - y_head) / max(1, y_south - y_head)
        for k, c in enumerate((STONE_LO, STONE_DK, OUTLINE)):
            px(img, x0 + k, y, dark(c, t * 0.8))
            px(img, x1 - 1 - k, y, dark(c, t * 0.8))
    # The rim: left, right and the near (south) lip.
    for (rx0, rx1) in ((x0 - rim, x0), (x1, x1 + rim)):
        rect(img, rx0, y_head, rx1, y_south + rim, STONE)
        vline(img, rx0, y_head, y_south + rim, STONE_MID)
        vline(img, rx1 - 1, y_head, y_south + rim, STONE_MID)
        for y in range(y_head + 7, y_south + rim, 8):
            hline(img, rx0, rx1, y, STONE_MID)
    rect(img, x0, y_south, x1, y_south + rim, STONE)
    hline(img, x0 - rim, x1 + rim, y_south, STONE_HI)
    for x in range(x0 - rim + 7, x1 + rim, 8):
        vline(img, x, y_south, y_south + rim, STONE_MID)
    # The lip's face: the rim's south edge drops a few px to the grass.
    rect(img, x0 - rim, y_south + rim, x1 + rim, y_south + rim + 3, STONE_LO)
    hline(img, x0 - rim, x1 + rim, y_south + rim + 3, OUTLINE)
    vline(img, x0 - rim - 1, y_head, y_south + rim + 4, OUTLINE)
    vline(img, x1 + rim, y_head, y_south + rim + 4, OUTLINE)
    # Under the lip, the dark mouth going on south: a band of ink just above the lip.
    hline(img, x0, x1, y_south - 1, INK)
    return tread_h


def stair_glow(x0, x1, y_head, y_south, steps):
    """The night's warm light rising from below: lit treads on the lower steps."""
    w, h = x1 - x0, y_south - y_head + 1
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    tread_h = (y_south - y_head) // steps
    for i in range(steps // 2, steps):
        t = (i - steps // 2) / max(1, steps - steps // 2 - 1)
        y = i * tread_h
        rect(img, 3, y, w - 3, y + tread_h - 2, mix(GLOW, EMBER, t))
        hline(img, 3, w - 3, y, mix(GLOW_HI, GLOW, t))
    rect(img, 3, steps * tread_h, w - 3, h - 1, EMBER)
    return img


def rail(length, height=12, width=6):
    """A low stone balustrade running north to south: its top as a strip, its south end face."""
    img = Image.new('RGBA', (width + 2, length + height + 1), (0, 0, 0, 0))
    rect(img, 1, 0, width + 1, length, STONE)
    vline(img, 1, 0, length, STONE_HI)
    vline(img, width, 0, length, STONE_MID)
    for y in range(7, length, 8):
        hline(img, 1, width + 1, y, STONE_MID)
    rect(img, 1, length, width + 1, length + height, STONE_MID)
    hline(img, 1, width + 1, length, STONE_HI)
    for y in range(length + 4, length + height, 4):
        hline(img, 1, width + 1, y, STONE_LO)
    vline(img, 0, 0, length + height + 1, OUTLINE)
    vline(img, width + 1, 0, length + height + 1, OUTLINE)
    hline(img, 0, width + 2, 0, OUTLINE)
    hline(img, 0, width + 2, length + height, OUTLINE)
    return img


def newel(height=14, w=9):
    """A stone newel post capping a rail's end, a small lantern standing on it (glass lit at night by a window)."""
    lan_h = 9
    img = Image.new('RGBA', (w, height + lan_h + 1), (0, 0, 0, 0))
    y0 = lan_h
    rect(img, 0, y0, w, y0 + height, STONE)
    vline(img, 1, y0, y0 + height, STONE_HI)
    vline(img, w - 2, y0, y0 + height, STONE_MID)
    rect(img, 0, y0, w, y0 + 3, CREAM)
    hline(img, 0, w, y0 + 3, STONE_MID)
    hline(img, 0, w, y0 + height - 1, STONE_LO)
    vline(img, 0, y0, y0 + height + 1, OUTLINE)
    vline(img, w - 1, y0, y0 + height + 1, OUTLINE)
    hline(img, 0, w, y0, OUTLINE)
    hline(img, 0, w, y0 + height, OUTLINE)
    # The lantern: a cap, glass, a base, in the square lamp's colors.
    cx = w // 2
    rect(img, cx - 2, 0, cx + 3, 2, BROWN)
    rect(img, cx - 3, 2, cx + 4, 7, OUTLINE)
    rect(img, cx - 2, 3, cx + 3, 6, (0xF8, 0xF8, 0xB0))
    px(img, cx - 1, 3, (0xF8, 0xF8, 0xF0))
    rect(img, cx - 3, 7, cx + 4, 9, WOOD_DK)
    return img


def signpost(board_w=15, board_h=19, arm=12, height=46):
    """A wooden post with an arm reaching left and the Lampkeepers' board hung under it."""
    w = arm + 5
    img = Image.new('RGBA', (w, height + 1), (0, 0, 0, 0))
    pxl = w - 4
    rect(img, pxl, 0, pxl + 3, height, WOOD)
    vline(img, pxl - 1, 0, height, BROWN)
    vline(img, pxl + 3, 0, height, BROWN)
    vline(img, pxl, 0, height, GOLD)
    hline(img, pxl - 1, pxl + 4, height, BROWN)
    rect(img, 0, 3, pxl, 6, WOOD)
    hline(img, 0, pxl, 2, BROWN)
    hline(img, 0, pxl, 6, BROWN)
    board = banner(board_w, board_h)
    img.alpha_composite(board, (1, 7))
    return img


def apron_and_clear(base, apron):
    grass_fill(base, CLEAR)
    paving(base, *apron)


def contract_without_xatu(c):
    c = copy.deepcopy(c)
    gone = {'dome-counter', 'dome-fence-l', 'dome-fence-r'}
    c['objects'] = [o for o in c['objects'] if o['id'] not in gone]
    # Grass tufts standing on what becomes paving or stairwell go too.
    cx0, cy0, cx1, cy1 = CLEAR
    c['plants'] = [p for p in c['plants'] if not (cx0 <= p['x'] < cx1 and cy0 <= p['footY'] < cy1)]
    c['stations']['appraisal'] = dict(XATU_TO)
    # The enclosure's colliders go with it; the concept's own are added after.
    cx0, cy0, cx1, cy1 = CLEAR
    c['colliders'] = [r for r in c['colliders'] if not (r[0] >= cx0 - 4 and r[0] + r[2] <= cx1 + 4 and r[1] >= cy0 - 2 and r[1] + r[3] <= cy1 + 2)]
    return c


def add_object(c, out, oid, img, x, y, foot_y, kind='building'):
    sheet = f'objects/{oid}.png'
    img.save(os.path.join(out, sheet))
    c['objects'].append({'id': oid, 'kind': kind, 'sheet': sheet, 'x': x, 'y': y, 'footY': foot_y})


def add_lamp(c, out, src, oid, x, y, flip=False):
    """One of the square's own lamp posts (its sheet reused, no new art), with its light."""
    img = Image.open(os.path.join(src, LAMP_SHEET)).convert('RGBA')
    if flip:
        img = ImageOps.mirror(img)
    lx = (img.width - LAMP_LIGHT[0]) if flip else LAMP_LIGHT[0]
    add_object(c, out, oid, img, x, y, y + LAMP_FOOT, kind='lamp')
    c['lamps'].append({'id': oid, 'x': x + 12.5, 'y': y + LAMP_FOOT + 5, 'light': [x + lx, y + LAMP_LIGHT[1]], 'radius': 54, 'color': '#ffc070'})


def add_window(c, out, wid, building, img, x, y, foot_y, light, radius, color='#f8b860'):
    sheet = f'windows/{wid}.png'
    img.save(os.path.join(out, sheet))
    c['windows'].append({'id': wid, 'building': building, 'sheet': sheet, 'x': x, 'y': y, 'color': color, 'light': list(light), 'radius': radius, 'footY': foot_y})


# ── Concept A: the lit door ───────────────────────────────────────────

def door_interior(w, h, steps=6):
    """Inside the dome's door: stairs going down away, lit from below, under the arch's shape."""
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    rect(img, 0, 0, w, h, INK)
    step_h = 3
    for i in range(steps):
        y = h - (i + 1) * step_h - 2
        t = i / steps
        inset = 2 + i
        rect(img, inset, y, w - inset, y + step_h, mix(STONE, INK, 0.15 + t * 0.7))
        hline(img, inset, w - inset, y, mix(STONE_HI, INK, 0.1 + t * 0.7))
        hline(img, inset, w - inset, y + step_h - 1, mix(STONE_DK, INK, 0.3 + t * 0.6))
    rect(img, 0, h - 2, w, h, STONE_MID)
    hline(img, 0, w, h - 2, STONE_HI)
    return img


def concept_a(c, base, src, out):
    apron = (600, 472, 698, 528)
    apron_and_clear(base, apron)
    # The dome's own door, opened: the scrollwork grille replaced by the stair going down inside.
    dome = Image.open(os.path.join(src, 'objects/dome-body.png')).convert('RGBA')
    dome_x, dome_y = 597, 362
    door = (637 - dome_x, 444 - dome_y, 661 - dome_x, 472 - dome_y)  # the black arch, in the sheet
    w, h = door[2] - door[0], door[3] - door[1]
    inner = door_interior(w, h)
    for y in range(h):
        for x in range(w):
            if dome.getpixel((door[0] + x, door[1] + y))[:3] in (INK, (0xC8, 0x98, 0x38), (0xF0, 0xE8, 0x88), (0xF8, 0xC8, 0x58), (0x90, 0x70, 0x48), (0x68, 0x58, 0x40)):
                # Only the opening (the dark and the gold grille on it), never the arch's stones.
                if _inside_arch(dome, door, x, y):
                    dome.putpixel((door[0] + x, door[1] + y), inner.getpixel((x, y)))
    sheet = 'objects/dome-body.png'
    dome.save(os.path.join(out, sheet))
    # A banner over the door, hung from the dome's wall.
    add_object(c, out, 'guild-banner', banner(15, 20), 642, 420, WALL_Y + 1)
    # Lamp posts at the apron's front corners, the post's own lantern facing in.
    add_lamp(c, out, src, 'guild-lamp-w', 598, 478)
    add_lamp(c, out, src, 'guild-lamp-e', 673, 478, flip=True)
    # The night: the door's interior lit, warmer than the dome's own window.
    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    for y in range(h):
        for x in range(w):
            p = dome.getpixel((door[0] + x, door[1] + y))
            if _inside_arch(dome, door, x, y):
                t = y / h
                glow.putpixel((x, y), (*mix(GLOW_HI, EMBER, 1 - t), 255) if p[:3] != INK else (*mix(GLOW, EMBER, 0.5), 255))
    c['windows'] = [wnd for wnd in c['windows'] if wnd['id'] != 'dome-body-door']
    add_window(c, out, 'guild-door', 'dome-body', glow, 637, 444, WALL_Y, (649, 462), 64, '#ffb060')
    c['colliders'] += [[600, 520, 8, 8], [690, 520, 8, 8]]


def _inside_arch(dome, door, x, y):
    """Is (x, y) inside the door's opening: between the arch's outline columns on its row."""
    row = [dome.getpixel((door[0] + i, door[1] + y)) for i in range(door[2] - door[0])]
    stones = [i for i, p in enumerate(row) if p[3] > 0 and p[:3] in ((0xF8, 0xC8, 0x88), (0xF8, 0xF8, 0xA8), (0xF0, 0xE8, 0x88), (0xC8, 0xA8, 0x78), (0xF8, 0xF8, 0xD0), (0xE8, 0xD0, 0x88))]
    left = [i for i in stones if i < (door[2] - door[0]) // 2]
    right = [i for i in stones if i >= (door[2] - door[0]) // 2]
    lo = max(left) + 1 if left else 0
    hi = min(right) if right else door[2] - door[0]
    return lo <= x < hi and dome.getpixel((door[0] + x, door[1] + y))[3] > 0


# ── Concept B: the grand stair ────────────────────────────────────────

def concept_b(c, base, src, out):
    x0, x1, y_head, y_south, rim = 616, 680, 490, 548, 6
    apron_and_clear(base, (600, 472, 700, y_head + 1))
    stairwell(base, x0, x1, y_head, y_south, 8, rim)
    # The balustrade either side, low (doc 80's fence class), its posts carrying the square's lamps.
    length = y_south + rim - y_head
    add_object(c, out, 'guild-rail-w', rail(length), x0 - rim - 8, y_head - 12, y_south + rim)
    add_object(c, out, 'guild-rail-e', rail(length), x1 + rim, y_head - 12, y_south + rim)
    # The rails' north ends carry newel lanterns (the dome's own painted lantern hangs just west of
    # the head, so a full post there would collide with it); the south ends carry the square's posts.
    for nid, nx in (('guild-newel-w', x0 - rim - 8), ('guild-newel-e', x1 + rim - 1)):
        n = newel()
        add_object(c, out, nid, n, nx, y_head - 12 - n.height + 9 + 6, y_head + 4)
        glass = Image.new('RGBA', (5, 3), (*GLOW_HI, 255))
        gx, gy = nx + n.width // 2 - 2, y_head - 12 - n.height + 9 + 6 + 3
        add_window(c, out, f'{nid}-glass', nid, glass, gx, gy, y_head + 4, (gx + 2.5, gy + 1.5), 40, '#ffc070')
    add_lamp(c, out, src, 'guild-lamp-sw', x0 - rim - 23, y_south - 38)
    add_lamp(c, out, src, 'guild-lamp-se', x1 + rim + 4, y_south - 38, flip=True)
    # The sign at the apron's east end, toward Ampharos, its board hanging over the paving.
    add_object(c, out, 'guild-sign', signpost(), 690, 438, 485)
    add_window(c, out, 'guild-stair-glow', 'guild-rail-w', stair_glow(x0, x1, y_head, y_south, 8), x0, y_head, y_south, ((x0 + x1) / 2, y_south - 8), 60, '#ffa850')
    c['colliders'] += [[x0 - rim - 8, y_head, rim + 8, length], [x1, y_head, rim + 8, length], [x0, y_south, x1 - x0, rim]]


# ── Concept C: the lamp arch ──────────────────────────────────────────

def arch(span, height=52, pillar=11):
    """Two stone pillars and a lintel, a banner on each pillar, the guild's lamp in a cradle on top."""
    w = span + 2 * pillar
    top = 16
    img = Image.new('RGBA', (w, height + top + 1), (0, 0, 0, 0))
    for px0 in (0, w - pillar):
        rect(img, px0, top + 8, px0 + pillar, top + height, STONE)
        vline(img, px0 + 1, top + 8, top + height, STONE_HI)
        vline(img, px0 + pillar - 2, top + 8, top + height, STONE_MID)
        for y in range(top + 15, top + height, 7):
            hline(img, px0, px0 + pillar, y, STONE_MID)
        rect(img, px0 - 0, top + height - 4, px0 + pillar, top + height, STONE_MID)
        vline(img, px0, top + 8, top + height + 1, OUTLINE)
        vline(img, px0 + pillar - 1, top + 8, top + height + 1, OUTLINE)
        hline(img, px0, px0 + pillar, top + height, OUTLINE)
        img.alpha_composite(banner(pillar - 2, 22), (px0 + 1, top + 14))
    # The lintel.
    rect(img, 0, top, w, top + 9, STONE)
    hline(img, 0, w, top + 1, STONE_HI)
    rect(img, 0, top + 7, w, top + 9, STONE_MID)
    hline(img, 0, w, top, OUTLINE)
    hline(img, 0, w, top + 9, OUTLINE)
    vline(img, 0, top, top + 10, OUTLINE)
    vline(img, w - 1, top, top + 10, OUTLINE)
    for x in range(8, w - 4, 10):
        vline(img, x, top + 2, top + 7, STONE_MID)
    # The cradle and the lamp (a gold glass orb; lit as a window at night), standing on the lintel.
    cx = w // 2
    rect(img, cx - 5, top - 3, cx + 6, top, GOLD)
    hline(img, cx - 5, cx + 6, top - 3, BROWN)
    oy = top - 9
    for y in range(-6, 7):
        for x in range(-6, 7):
            d = x * x + y * y
            if d <= 25:
                px(img, cx + x, oy + y, GOLD_HI if (x + y) < -2 else GOLD)
            elif d <= 36:
                px(img, cx + x, oy + y, OUTLINE)
    px(img, cx - 2, oy - 2, STONE_HI)
    px(img, cx - 3, oy - 2, STONE_HI)
    return img


def concept_c(c, base, src, out):
    x0, x1, y_head, y_south, rim = 612, 684, 492, 552, 5
    apron_and_clear(base, (600, 472, 700, y_head + 1))
    tread_h = stairwell(base, x0, x1, y_head, y_south, 8, rim)
    span = x1 - x0 + 2 * rim - 2
    a = arch(span)
    ax, ay = x0 - rim - 11 + 1, y_head + 2 - a.height
    add_object(c, out, 'guild-arch', a, ax, ay, y_head + 2)
    # The lamp on the arch, lit at night with a big warm reach.
    cx = ax + a.width // 2
    orb = Image.new('RGBA', (13, 13), (0, 0, 0, 0))
    for y in range(13):
        for x in range(13):
            d = (x - 6) ** 2 + (y - 6) ** 2
            if d <= 26:
                orb.putpixel((x, y), (*mix(GLOW_HI, GLOW, d / 26), 255))
    add_window(c, out, 'guild-arch-lamp', 'guild-arch', orb, cx - 6, ay + 16 - 9 - 6, y_head + 2, (cx, ay + 16 - 9), 96, '#ffc070')
    # Footlights: a lamp set in each side wall at every step, and the treads they light. One lit
    # sheet (a sparse sheet of dots alone did not show at night; a solid one, as B's, does).
    lights = stair_glow(x0, x1, y_head, y_south, 8)
    for i in range(8):
        y = i * tread_h + 2
        for x in (1, x1 - x0 - 3):
            rect(lights, x, y, x + 2, y + 2, GLOW_HI)
    for i in range(0, 4):
        y = i * tread_h
        rect(lights, 1, y + 2, 3, y + 4, GLOW_HI)
        rect(lights, x1 - x0 - 3, y + 2, x1 - x0 - 1, y + 4, GLOW_HI)
    add_window(c, out, 'guild-footlights', 'guild-arch', lights, x0, y_head, y_south, ((x0 + x1) / 2, (y_head + y_south) / 2), 72, '#ffb060')
    for i in range(8):
        y = y_head + i * tread_h + 2
        for x in (x0 + 1, x1 - 3):
            rect(base, x, y, x + 2, y + 2, STONE_DK)
            px(base, x, y, GOLD)
    c['colliders'] += [[x0 - rim, y_head, rim, y_south - y_head], [x1, y_head, rim, y_south - y_head], [x0, y_south, x1 - x0, rim]]


CONCEPTS = {'A': concept_a, 'B': concept_b, 'C': concept_c}

# Xatu's two brick columns are not only the `dome-fence-*` objects: their caps
# are painted into the dome's own sheet, below its wall (sheet x 8-15 and
# 87-94, rows 102-109). They go with the counter.
COLUMN_CAPS = ((6, 101, 17, 111), (86, 101, 98, 111))


def clear_column_caps(out):
    path = os.path.join(out, 'objects/dome-body.png')
    dome = Image.open(path).convert('RGBA')
    for (x0, y0, x1, y1) in COLUMN_CAPS:
        rect(dome, x0, y0, x1, y1, (0, 0, 0, 0))
    dome.save(path)


BOARD = (586, 410, 714, 566)


def is_new(row):
    """A sheet this script drew (`guild-*`), not Ampharos's own `guild-ampharos*`."""
    return row['id'].startswith('guild-') and not row['id'].startswith('guild-ampharos')


def art_board(src, out, night=False, scale=4):
    """
    Only the new pixels, on flat grass: the base's changed pixels and the
    concept's own sheets (`guild-*`), by foot line; at night their lit sheets
    on top. The square's own art (the dome, its reused lamp posts) is left
    out, so the board holds nothing but this script's drawing.
    """
    x0, y0, x1, y1 = BOARD
    board = Image.new('RGBA', (x1 - x0, y1 - y0), (*GRASS, 255))
    old = Image.open(os.path.join(src, 'base.png')).convert('RGBA')
    new = Image.open(os.path.join(out, 'base.png')).convert('RGBA')
    for y in range(y0, y1):
        for x in range(x0, x1):
            p = new.getpixel((x, y))
            inside = CLEAR[0] <= x < CLEAR[2] and CLEAR[1] <= y < CLEAR[3]
            if (inside or p != old.getpixel((x, y))) and p[:3] != GRASS:
                board.putpixel((x - x0, y - y0), p)
    c = json.load(open(os.path.join(out, 'square-v5.json')))
    mine = sorted((o for o in c['objects'] if is_new(o) and o.get('kind') != 'lamp'), key=lambda o: o['footY'])
    for o in mine:
        board.alpha_composite(Image.open(os.path.join(out, o['sheet'])).convert('RGBA'), (round(o['x']) - x0, round(o['y']) - y0))
    if night:
        dim = Image.new('RGBA', board.size, (20, 28, 60, 150))
        board = Image.alpha_composite(board, dim)
        for w in c['windows']:
            if is_new(w):
                board.alpha_composite(Image.open(os.path.join(out, w['sheet'])).convert('RGBA'), (round(w['x']) - x0, round(w['y']) - y0))
    return board.resize((board.width * scale, board.height * scale), Image.NEAREST)


def main(src, out_root):
    original = json.load(open(os.path.join(src, 'square-v5.json')))
    for cid, draw in CONCEPTS.items():
        out = os.path.join(out_root, cid)
        if os.path.exists(out):
            shutil.rmtree(out)
        shutil.copytree(src, out, ignore=shutil.ignore_patterns('atlas', 'atlas.json', 'atlas.png', 'need.txt'))
        c = contract_without_xatu(original)
        base = Image.open(os.path.join(src, 'base.png')).convert('RGBA')
        draw(c, base, src, out)
        clear_column_caps(out)
        base.save(os.path.join(out, 'base.png'))
        with open(os.path.join(out, 'square-v5.json'), 'w') as f:
            json.dump(c, f, indent=1)
        for night in (False, True):
            art_board(src, out, night).save(os.path.join(out_root, f'{cid}-board-{"night" if night else "day"}.png'))
        print(cid, 'written:', len(c['objects']), 'objects,', len(c['windows']), 'windows,', len(c['lamps']), 'lamps')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
