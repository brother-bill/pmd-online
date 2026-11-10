"""Stage the sixteen owner-accepted hero houses (ticket #2474) as CDN sheets.

    python3 docs/art/themed-house-2474/pipeline/hero_houses.py build \
        --source ~/pokemon-assets/custom/houses/starter-concepts-20261109-fixed

Input: the sixteen owner-accepted day exteriors (2026-11-10), one 112x112 RGBA
PNG per starter line, its file name containing the line's theme
(`bulbasaur`, ... `phanpy`). Output, all under `docs/art/themed-house-2474/`:

    accepted/source/<theme>.png               the accepted bytes, copied as they are
    staging/objects/House_Hero_<Species>_V1.None.png / .json   day sheet + atlas
    staging/objects/House_Hero_<Species>_V1.Night.png / .json  night sheet + atlas
    staging/objects/manifest-entries.json     the 32 entries to merge into objects/manifest.json
    accepted/acceptance.json                  hashes, method, masks, checks
    review/<theme>.png                        3x contact sheet, outside staging

The grid is the plain V2 house's, exactly (`house-redraw-2015/brief.md`): a
448x336 sheet of 112x112 cells, rows closed / ajar / open, four night-flicker
columns, `row_directions = [closed, ajar, open]`, no trim, no rotation.

Every derived cell is the accepted picture with only these changes, each
confined to that design's mask in `masks.json` and never touching alpha:

- Day, closed: the accepted pixels, byte for byte, in all four columns.
- Day, open: the door leaf's opaque pixels become the plain house's dark
  interior (7, 24, 0), as the accepted V2 open row does.
- Day, ajar: the leaf narrowed toward its hinge (nearest neighbor, sampling
  the leaf's own pixels) so the latch-side 3/16 of it opens onto the interior
  color, the proportion of the accepted V2 ajar row (3 of 16 columns).
- Night: every opaque pixel through the plain house's accepted night. A
  color the V2 day sheet has takes V2's own night color, exactly. Any other
  color takes V2's night as one hue-keeping grade fitted to V2's 25 color
  pairs: night = a * day + b * luma(day) + tint (a and b shared by the three
  channels, tint per channel; values in acceptance.json). A free 3x4 affine
  fits V2 a little closer but rotates hues V2's warm palette never shows
  (a blue roof went teal), and a design's hue is its identity. Glass takes V2's four flicker colors, one a
  column. A door's revealed interior stays the interior color at night, as in V2.

Glass is found, never painted: inside each window box, the 4-connected runs
of glass-like pixels (luma <= the design's `glass_max_luma`, or one of its
`glass_colors`, the reflections painted on the pane) that touch neither the
box's edge nor transparency, and are at least GLASS_MIN_RUN pixels (smaller
runs are shading specks in the frame). Each design frames its panes in its own color, so
the frame and mullions bound the runs, and the outline outside the frame
always runs on past the box and is dropped.

The output is a pure function of the inputs: two runs write the same bytes.
Stdlib only; PNG I/O is `docs/reference/zone-paintings/pipeline/pngio.py`.
"""
import argparse
import hashlib
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..'))
APP = os.path.normpath(os.path.join(ROOT, '..', '..', '..'))
sys.path.insert(0, os.path.join(APP, 'docs', 'reference', 'zone-paintings', 'pipeline'))
import pngio  # noqa: E402

# The first child's table (`themed-house-2020/compatibility.json`), in order.
THEMES = (
    'bulbasaur', 'charmander', 'squirtle', 'pikachu', 'chikorita', 'cyndaquil',
    'totodile', 'treecko', 'torchic', 'mudkip', 'turtwig', 'chimchar',
    'piplup', 'shinx', 'riolu', 'phanpy',
)
CELL = 112
ROWS = ('closed', 'ajar', 'open')
COLUMNS = 4
INTERIOR = (7, 24, 0)
# Default darkness for glass (V2's glass is 7,24,0, luma 16); a design may set its own.
GLASS_MAX_LUMA = 35
# A closed run smaller than this is a shading speck in the frame, not a pane (Shinx's smallest pane is 4).
GLASS_MIN_RUN = 4
# The latch-side share of the leaf an ajar door opens: the V2 ajar row's 3 of 16 columns.
AJAR_OPEN = (3, 16)

V2_DIR = os.path.join(APP, 'docs', 'art', 'house-redraw-2015', 'accepted')
V2_DAY = os.path.join(V2_DIR, 'House_Normal_V2.None.png')
V2_NIGHT = os.path.join(V2_DIR, 'House_Normal_V2.Night.png')


class BuildError(ValueError):
    pass


def sha256(blob):
    return hashlib.sha256(blob).hexdigest()


def read_bytes(path):
    with open(path, 'rb') as f:
        return f.read()


def write_bytes(path, blob):
    with open(path, 'wb') as f:
        f.write(blob)
    return blob


def species(theme):
    return theme[0].upper() + theme[1:]


def sheet_key(theme, suffix):
    return f'House_Hero_{species(theme)}_V1.{suffix}'


def luma(rgb):
    return (299 * rgb[0] + 587 * rgb[1] + 114 * rgb[2]) // 1000


def in_box(x, y, box):
    x0, y0, x1, y1 = box
    return x0 <= x < x1 and y0 <= y < y1


# ─── the plain house's night, learnt from its accepted pair ───

def _solve(matrix, vector):
    n = len(vector)
    m = [list(row) + [vector[i]] for i, row in enumerate(matrix)]
    for c in range(n):
        pivot = max(range(c, n), key=lambda r: abs(m[r][c]))
        if abs(m[pivot][c]) < 1e-12:
            raise BuildError('the V2 color pairs do not determine a grade')
        m[c], m[pivot] = m[pivot], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [a - f * b for a, b in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def _luma_f(rgb):
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]


def learn_night(day, night):
    """V2's exact day->night color map (glass excluded), its four glass colors, and the
    hue-keeping grade fitted to the map for colors V2 does not have."""
    pairs, glass = {}, None
    for y in range(CELL):
        for x in range(CELL):
            a = day.pixel(x, y)
            if a[3] == 0:
                continue
            phases = tuple(night.pixel(x + CELL * c, y)[:3] for c in range(COLUMNS))
            if len(set(phases)) > 1:
                if glass is not None and glass != phases:
                    raise BuildError('V2 glass flickers through more than one ramp')
                glass = phases
                continue
            seen = pairs.setdefault(a[:3], phases[0])
            if seen != phases[0]:
                raise BuildError(f'V2 maps day color {a[:3]} to two night colors')
    if glass is None:
        raise BuildError('V2 night has no flickering glass')
    # Least squares for (a, b, tint R, tint G, tint B) over every channel of every pair.
    rows, ys = [], []
    for d, n in pairs.items():
        for ch in range(3):
            rows.append([d[ch], _luma_f(d)] + [1.0 if c == ch else 0.0 for c in range(3)])
            ys.append(n[ch])
    xtx = [[sum(r[i] * r[j] for r in rows) for j in range(5)] for i in range(5)]
    xty = [sum(r[i] * y for r, y in zip(rows, ys)) for i in range(5)]
    a, b, *tint = [round(v, 6) for v in _solve(xtx, xty)]
    grade = {'a': a, 'b': b, 'tint': tint}
    errors = [max(abs(_grade(d, grade)[c] - n[c]) for c in range(3)) for d, n in pairs.items()]
    grade['fitToV2'] = {'meanWorstChannelError': round(sum(errors) / len(errors), 2), 'worst': max(errors)}
    return {'pairs': pairs, 'glass': glass, 'grade': grade}


def _grade(rgb, grade):
    lum = _luma_f(rgb)
    return tuple(max(0, min(255, int(grade['a'] * rgb[c] + grade['b'] * lum + grade['tint'][c] + 0.5)))
                 for c in range(3))


def graded(rgb, night):
    exact = night['pairs'].get(rgb)
    return exact if exact is not None else _grade(rgb, night['grade'])


# ─── one design ───

def validate_source(img, theme):
    if (img.width, img.height) != (CELL, CELL):
        raise BuildError(f'{theme}: {img.width}x{img.height}, not {CELL}x{CELL}')
    alphas = {img.rgba[i] for i in range(3, len(img.rgba), 4)}
    opaque = [(x, y) for y in range(CELL) for x in range(CELL) if img.pixel(x, y)[3]]
    if not opaque:
        raise BuildError(f'{theme}: no opaque pixels')
    bottom = max(y for _, y in opaque)
    return {
        'sourceMode': img.source_mode,
        'partialAlpha': sorted(a for a in alphas if a not in (0, 255)) != [],
        'opaquePixels': len(opaque),
        'opaqueColors': len({img.pixel(x, y)[:3] for x, y in opaque}),
        'alphaBounds': [min(x for x, _ in opaque), min(y for _, y in opaque),
                        max(x for x, _ in opaque) + 1, bottom + 1],
        'transparentRowsBelowContact': CELL - 1 - bottom,
    }


def validate_masks(theme, mask):
    door = mask.get('door')
    if door is not None:
        x0, y0, x1, y1 = door
        if not (0 <= x0 < x1 <= CELL and 0 <= y0 < y1 <= CELL):
            raise BuildError(f'{theme}: door box {door} outside the cell')
        if mask.get('hinge', 'left') not in ('left', 'right'):
            raise BuildError(f'{theme}: hinge must be left or right')
    for box in mask.get('glass', []):
        x0, y0, x1, y1 = box
        if not (0 <= x0 < x1 <= CELL and 0 <= y0 < y1 <= CELL):
            raise BuildError(f'{theme}: glass box {box} outside the cell')
    if not 0 <= mask.get('glass_max_luma', GLASS_MAX_LUMA) <= 255:
        raise BuildError(f'{theme}: glass_max_luma outside 0-255')


def door_cell(src, mask, pose):
    """The closed picture with the door leaf moved to `pose`. Alpha is the closed cell's."""
    out = pngio.Image(CELL, CELL, bytearray(src.rgba), src.source_mode)
    door = mask.get('door')
    if pose == 'closed' or door is None:
        return out, set()
    x0, y0, x1, y1 = door
    width = x1 - x0
    leaf = max(1, width - max(1, round(width * AJAR_OPEN[0] / AJAR_OPEN[1])))
    hinge_left = mask.get('hinge', 'left') == 'left'
    revealed = set()
    for y in range(y0, y1):
        for x in range(x0, x1):
            i = (y * CELL + x) * 4
            if not src.rgba[i + 3]:
                continue
            offset = (x - x0) if hinge_left else (x1 - 1 - x)
            if pose == 'ajar' and offset < leaf:
                # The leaf narrowed toward its hinge: sample the closed leaf's own pixels.
                sample = offset * width // leaf
                sx = x0 + sample if hinge_left else x1 - 1 - sample
                s = (y * CELL + sx) * 4
                if src.rgba[s + 3]:
                    out.rgba[i:i + 3] = src.rgba[s:s + 3]
                    continue
            out.rgba[i:i + 3] = bytes(INTERIOR)
            revealed.add((x, y))
    return out, revealed


def glass_pixels(src, mask):
    limit = mask.get('glass_max_luma', GLASS_MAX_LUMA)
    extra = {tuple(c) for c in mask.get('glass_colors', [])}

    def glassy(x, y):
        p = src.pixel(x, y)
        return p[3] and (luma(p[:3]) <= limit or p[:3] in extra)

    found = set()
    for x0, y0, x1, y1 in mask.get('glass', []):
        seen = set()
        for sy in range(y0, y1):
            for sx in range(x0, x1):
                if (sx, sy) in seen or not glassy(sx, sy):
                    continue
                run, stack, open_ = [], [(sx, sy)], False
                seen.add((sx, sy))
                while stack:
                    x, y = stack.pop()
                    run.append((x, y))
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                        if not (x0 <= nx < x1 and y0 <= ny < y1) or not src.pixel(nx, ny)[3]:
                            open_ = True
                        elif (nx, ny) not in seen and glassy(nx, ny):
                            seen.add((nx, ny))
                            stack.append((nx, ny))
                if not open_ and len(run) >= GLASS_MIN_RUN:
                    found.update(run)
    return found


def night_cell(day_cell, revealed, glass, night, column):
    out = pngio.Image(CELL, CELL, bytearray(day_cell.rgba), day_cell.source_mode)
    for y in range(CELL):
        for x in range(CELL):
            i = (y * CELL + x) * 4
            if not out.rgba[i + 3]:
                continue
            if (x, y) in revealed:
                rgb = INTERIOR
            elif (x, y) in glass:
                rgb = night['glass'][column]
            else:
                rgb = graded(tuple(out.rgba[i:i + 3]), night)
            out.rgba[i:i + 3] = bytes(rgb)
    return out


def compose(cells):
    """cells[row][col] -> one 448x336 sheet."""
    width, height = CELL * COLUMNS, CELL * len(ROWS)
    rgba = bytearray(width * height * 4)
    for r, row in enumerate(cells):
        for c, cell in enumerate(row):
            for y in range(CELL):
                dst = ((r * CELL + y) * width + c * CELL) * 4
                rgba[dst:dst + CELL * 4] = cell.row(y)
    return pngio.Image(width, height, rgba)


def atlas(key):
    """The atlas JSON, in the accepted V2 atlas's exact shape and bytes."""
    frames = {}
    for r in range(len(ROWS)):
        for c in range(COLUMNS):
            frames[f'{key}_{r:03d}_{c:03d}.png'] = {
                'frame': {'x': c * CELL, 'y': r * CELL, 'w': CELL, 'h': CELL},
                'rotated': False,
                'trimmed': False,
                'spriteSourceSize': {'x': 0, 'y': 0, 'w': CELL, 'h': CELL},
                'sourceSize': {'w': CELL, 'h': CELL},
            }
    body = {
        'frames': frames,
        'meta': {
            'image': f'{key}.png',
            'format': 'RGBA8888',
            'size': {'w': CELL * COLUMNS, 'h': CELL * len(ROWS)},
            'scale': '1',
        },
    }
    return (json.dumps(body, indent=2) + '\n').encode()


def manifest_entry(key, accepted_on):
    name, suffix = key.rsplit('.', 1)
    return {
        'key': key, 'name': name, 'suffix': suffix,
        'image': f'{key}.png', 'json': f'{key}.json',
        'width': CELL * COLUMNS, 'height': CELL * len(ROWS),
        'rows': len(ROWS), 'frames_per_row': COLUMNS,
        'frame_width': CELL, 'frame_height': CELL,
        'row_directions': list(ROWS), 'flip_hint': False,
        'notes': [f'Owner-accepted {accepted_on} (#2474): 3 door rows x 4 night-flicker columns'],
    }


def checks(day_cells, night_cells, mask, glass, src):
    """The sheet contract, proved on the cells actually written."""
    closed_alpha = bytes(src.rgba[3::4])
    door = mask.get('door')
    result = {'dayColumnsIdenticalWithinEachRow': True, 'allCellAlphaIdenticalToClosedDay': True,
              'dayDoorEditsInsideDoorBox': True, 'nightPhaseDifferencesInsideGlass': True,
              'closedDayIsTheAcceptedPicture': bytes(day_cells[0][0].rgba) == bytes(src.rgba)}
    for r in range(len(ROWS)):
        for c in range(COLUMNS):
            for cell in (day_cells[r][c], night_cells[r][c]):
                if bytes(cell.rgba[3::4]) != closed_alpha:
                    result['allCellAlphaIdenticalToClosedDay'] = False
            if bytes(day_cells[r][c].rgba) != bytes(day_cells[r][0].rgba):
                result['dayColumnsIdenticalWithinEachRow'] = False
        for y in range(CELL):
            for x in range(CELL):
                if day_cells[r][0].pixel(x, y) != src.pixel(x, y) and not (door and in_box(x, y, door)):
                    result['dayDoorEditsInsideDoorBox'] = False
                phases = {night_cells[r][c].pixel(x, y) for c in range(COLUMNS)}
                if len(phases) > 1 and (x, y) not in glass:
                    result['nightPhaseDifferencesInsideGlass'] = False
    return result


def find_sources(source_dir):
    names = sorted(n for n in os.listdir(source_dir) if n.lower().endswith('.png'))
    found = {}
    for theme in THEMES:
        hits = [n for n in names if theme in n.lower()]
        if len(hits) != 1:
            raise BuildError(f'{theme}: expected exactly one PNG in {source_dir}, found {hits}')
        found[theme] = os.path.join(source_dir, hits[0])
    extra = sorted(set(names) - {os.path.basename(p) for p in found.values()})
    if extra:
        raise BuildError(f'unexpected PNGs in {source_dir}: {extra}')
    return found


def build(source_dir, out_root=ROOT, masks_path=None, accepted_on='2026-11-10', review=True):
    masks_path = masks_path or os.path.join(ROOT, 'masks.json')
    if not os.path.exists(masks_path):
        raise BuildError(f'{masks_path} is missing: one door box and glass boxes per design (README)')
    masks = json.loads(read_bytes(masks_path))
    night = learn_night(pngio.read(V2_DAY), pngio.read(V2_NIGHT))
    staging = os.path.join(out_root, 'staging', 'objects')
    accepted = os.path.join(out_root, 'accepted')
    source_copy = os.path.join(accepted, 'source')
    review_dir = os.path.join(out_root, 'review')
    for d in (staging, source_copy) + ((review_dir,) if review else ()):
        os.makedirs(d, exist_ok=True)

    record = {
        'status': f'OWNER_ACCEPTED_{accepted_on}',
        'ticket': 2474,
        'decision': 'Owner accepted the sixteen themed tier-1 exteriors (one per starter line) as the day art.',
        'grid': {'sheet': [CELL * COLUMNS, CELL * len(ROWS)], 'frame': [CELL, CELL],
                 'rows': list(ROWS), 'columns': COLUMNS, 'anchor': [CELL // 2, CELL], 'origin': [0.5, 1]},
        'method': {
            'dayClosed': 'the accepted PNG, byte for byte, in all four columns',
            'dayOpen': f'door-box opaque pixels -> interior {list(INTERIOR)} (as V2 open)',
            'dayAjar': f'door leaf narrowed toward its hinge by nearest-neighbor sampling of its own pixels; latch-side {AJAR_OPEN[0]}/{AJAR_OPEN[1]} interior',
            'night': 'V2 day->night color map exactly where V2 has the color, else the hue-keeping grade below '
                     '(a * day + b * luma + tint); '
                     'glass (closed runs of glass-like pixels inside a window box, per design threshold and colors) takes V2 flicker colors by column; revealed interior unchanged',
            'v2Inputs': {os.path.basename(p): sha256(read_bytes(p)) for p in (V2_DAY, V2_NIGHT)},
            'v2ColorPairs': len(night['pairs']),
            'glassRamp': [list(c) for c in night['glass']],
            'nightGrade': night['grade'],
        },
        'cdnKeys': [], 'manifestEntries': [], 'designs': {},
    }
    entries = []
    for theme, path in find_sources(source_dir).items():
        blob = read_bytes(path)
        src = pngio.decode(blob)
        facts = validate_source(src, theme)
        if theme not in masks:
            raise BuildError(f'{theme}: no row in masks.json; author its door box and glass boxes first')
        mask = masks[theme]
        validate_masks(theme, mask)
        glass = glass_pixels(src, mask)
        day_cells, night_cells = [], []
        for r, pose in enumerate(ROWS):
            cell, revealed = door_cell(src, mask, pose)
            day_cells.append([cell] * COLUMNS)
            night_cells.append([night_cell(cell, revealed, glass, night, c) for c in range(COLUMNS)])
        shutil.copyfile(path, os.path.join(source_copy, f'{theme}.png'))
        new_colors = {src.pixel(x, y)[:3] for y in range(CELL) for x in range(CELL)
                       if src.pixel(x, y)[3] and src.pixel(x, y)[:3] not in night['pairs']}
        design = {'source': os.path.basename(path), 'sourceSha256': sha256(blob), 'sourceBytes': len(blob),
                  **facts, 'masks': mask, 'glassPixels': len(glass),
                  'colorsSharedWithV2': facts['opaqueColors'] - len(new_colors),
                  'colorsGradedByFit': len(new_colors),
                  'checks': checks(day_cells, night_cells, mask, glass, src), 'sheets': {}}
        for suffix, cells in (('None', day_cells), ('Night', night_cells)):
            key = sheet_key(theme, suffix)
            png = pngio.write(os.path.join(staging, f'{key}.png'), compose(cells))
            js = atlas(key)
            write_bytes(os.path.join(staging, f'{key}.json'), js)
            design['sheets'][key] = {'png': f'{key}.png', 'pngSha256': sha256(png), 'pngBytes': len(png),
                                     'atlas': f'{key}.json', 'atlasSha256': sha256(js), 'atlasBytes': len(js)}
            record['cdnKeys'] += [f'objects/{key}.png', f'objects/{key}.json']
            entries.append(manifest_entry(key, accepted_on))
        if review:
            contact = compose([[day_cells[r][0], *night_cells[r][:3]] for r in range(len(ROWS))])
            pngio.write(os.path.join(review_dir, f'{theme}.png'), scaled(contact, 3), fast=True)
        record['designs'][theme] = design
    record['manifestEntries'] = entries
    write_bytes(os.path.join(staging, 'manifest-entries.json'), (json.dumps(entries, indent=2) + '\n').encode())
    write_bytes(os.path.join(accepted, 'acceptance.json'), (json.dumps(record, indent=2) + '\n').encode())
    failed = [f'{t}: {k}' for t, d in record['designs'].items() for k, ok in d['checks'].items() if not ok]
    if failed:
        raise BuildError('sheet contract failed: ' + '; '.join(failed))
    return record


def scaled(img, k):
    w, h = img.width * k, img.height * k
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            s = ((y // k) * img.width + x // k) * 4
            d = (y * w + x) * 4
            rgba[d:d + 4] = img.rgba[s:s + 4]
    return pngio.Image(w, h, rgba)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = parser.add_subparsers(dest='command', required=True)
    b = sub.add_parser('build', help='derive, validate and stage the sixteen designs')
    b.add_argument('--source', required=True, help='directory of the sixteen accepted 112x112 PNGs')
    b.add_argument('--masks', help='masks.json (default: beside the pipeline)')
    b.add_argument('--no-review', action='store_true', help='skip the 3x contact sheets')
    args = parser.parse_args(argv)
    try:
        record = build(os.path.expanduser(args.source), masks_path=args.masks, review=not args.no_review)
    except BuildError as error:
        print(f'hero_houses: {error}', file=sys.stderr)
        return 1
    print(f'staged {len(record["cdnKeys"])} objects for {len(record["designs"])} designs')
    return 0


if __name__ == '__main__':
    sys.exit(main())
