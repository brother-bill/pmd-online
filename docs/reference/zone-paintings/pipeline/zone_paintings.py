#!/usr/bin/env python3
"""Rescue Team zone paintings → `staging/feature/zone/` (friend-areas epic, step 1).

    # 1. look first: per-image edge report, nothing written
    python3 zone_paintings.py inspect --inbox ~/pokemon-assets/custom/inbox/rescue-team-friend-areas

    # 2. normalise + dedupe + manifest + contact sheet
    python3 zone_paintings.py build \
        --inbox   ~/pokemon-assets/custom/inbox/rescue-team-friend-areas \
        --staging ~/pokemon-assets/pipeline/staging

    # 3. then, from the host:  fleet run cdn.plan --param dir=feature/zone

Stdlib only (see pngio.py). The inbox is untrusted downloads: this reads
`catalogue.json` as JSON and each PNG as bytes through our own decoder, and
never imports, executes or shells out to anything in that directory.

What `build` does to each catalogue entry, in order:

1. Drops the section-header image (catalogue index 58, `SECTION_HEADER_INDEX`)
   — it is a title card, not art. The run fails unless it is not a boss
   arena name, so an off-by-one cannot silently drop a painting.
2. Decodes to 8-bit RGBA (palette, grey and RGB sources included). Native
   pixels: no resize, no filter, no colour change.
3. Trims letterbox edges: a whole edge row/column of ONE colour that is
   near-black (max channel <= `LETTERBOX_MAX_CHANNEL`) or fully clear, peeled
   repeatedly. Scenery is never auto-cropped: a side that would lose more than
   `MAX_AUTO_TRIM` of the image is left alone and flagged. GBA UI bars (a text
   box, a status strip) are not uniform, so the auto rule cannot see them —
   `inspect` flags dark edge bands for review, and a reviewed crop goes in
   `crops.json` next to this script (`{slug: {x, y, w, h, why}}`), which wins
   over the auto trim.
4. Dedupes by PIXELS (sha256 of `WxH` + RGBA), not file bytes, so two
   encodings of one scene are one painting:
   - against `feature/district/*` (the seven live paintings, fetched from the
     CDN or `--district-dir`): a match is NOT staged; the manifest entry's
     `image` is the district key and `reuses` says so;
   - against each other: the first in catalogue order is staged, a later
     copy's `image` points at it and `duplicate_of` names it.
5. Writes `feature/zone/<slug>.png` and `feature/zone/manifest.json`.

Outside staging (staging is uploaded wholesale, so nothing else goes in it):
`pipeline/reports/zone-paintings.json` (every trim/crop/dedupe decision) and
`pipeline/sheets/zone-paintings.png` + `.html` (the contact sheet).
"""
import argparse
import datetime
import hashlib
import html
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pngio  # noqa: E402
import sheetfont  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))

ZONE_PREFIX = 'feature/zone'
DISTRICT_PREFIX = 'feature/district'
DISTRICT_PAINTINGS = ('forest', 'cliff', 'cavestop', 'snow', 'canyon', 'spring', 'garden')
DEFAULT_CDN = 'https://assets.tahatime.com'

# Catalogue position of the album's section-header card (owner, 2026-10-13).
SECTION_HEADER_INDEX = 58

# The eleven unique boss arenas; everything else is a friend area.
BOSS_ARENAS = (
    'Frosty Grotto', 'Magma Cavern', 'Mt. Blaze', 'Mt. Faraway', 'Silver Trench',
    'Mt. Thunder', 'Northern Range', 'Mt. Steel', 'Stormy Sea', 'Sky Tower',
    'Sinister Woods',
)
EXPECTED = {'friend-area': 58, 'boss-arena': 11}

LETTERBOX_MAX_CHANNEL = 16
MAX_AUTO_TRIM = 0.25
# `inspect`: an edge band this dark (share of near-black pixels per row) is
# flagged as a possible UI bar for a human to look at.
DARK_BAND_SHARE = 0.85
DARK_BAND_MIN_ROWS = 4

SLUG_RE = re.compile(r'^[a-z0-9]+(?:-[a-z0-9]+)*$')


def norm(text):
    return re.sub(r'[^a-z0-9]', '', text.lower())


BOSS_KEYS = {norm(n) for n in BOSS_ARENAS}


# ── catalogue ────────────────────────────────────────────────────────────────

class CatalogueError(ValueError):
    pass


def _entries(raw):
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        lists = [v for v in raw.values() if isinstance(v, list) and v and all(isinstance(e, dict) for e in v)]
        if len(lists) == 1:
            return lists[0]
    raise CatalogueError('catalogue.json is neither a list of entries nor an object holding exactly one')


def _first(entry, *keys):
    for k in keys:
        v = entry.get(k)
        if isinstance(v, (str, int)) and str(v).strip():
            return str(v).strip()
    return None


def load_catalogue(inbox):
    """Entries in catalogue order, each with index, file, slug, name, group, source."""
    with open(os.path.join(inbox, 'catalogue.json'), encoding='utf-8') as f:
        raw = json.load(f)
    pngs = sorted(n for n in os.listdir(inbox) if n.lower().endswith('.png'))
    out = []
    for pos, entry in enumerate(_entries(raw)):
        slug = _first(entry, 'slug')
        name = _first(entry, 'name', 'title')
        group = _first(entry, 'group', 'section', 'region')
        source = _first(entry, 'imgur', 'imgur_id', 'imgurId', 'id', 'source')
        index = int(_first(entry, 'index', 'n', 'nn') or pos)
        if not slug or not name:
            raise CatalogueError(f'catalogue entry {pos} has no slug/name: {entry!r}')
        file = _first(entry, 'file', 'filename', 'path')
        if file:
            file = os.path.basename(file)
        else:
            hits = [n for n in pngs if re.fullmatch(r'\d+-' + re.escape(slug) + r'\.png', n, re.I)]
            if len(hits) != 1:
                raise CatalogueError(f'entry {pos} ({slug}): expected one NN-{slug}.png, found {hits}')
            file = hits[0]
        if file not in pngs:
            raise CatalogueError(f'entry {pos} ({slug}): {file} is not in the inbox')
        prefix = re.match(r'(\d+)-', file)
        out.append({
            'pos': pos,
            'index': index,
            'file_number': int(prefix.group(1)) if prefix else None,
            'file': file,
            'slug': slug,
            'name': name,
            'group': group,
            'source': source,
            'kind': entry.get('kind') if entry.get('kind') in EXPECTED else None,
        })
    return out


def classify(entries, header_index=SECTION_HEADER_INDEX):
    """Drop the section header and assign `kind`. Returns (kept, dropped)."""
    dropped = [e for e in entries if e['index'] == header_index]
    if len(dropped) != 1:
        raise CatalogueError(f'expected exactly one entry at index {header_index}, found {len(dropped)}')
    header = dropped[0]
    if norm(header['name']) in BOSS_KEYS or norm(header['slug']) in BOSS_KEYS:
        raise CatalogueError(f'index {header_index} is {header["name"]!r}, a boss arena — '
                             'the header index is off by one; check catalogue.json')
    kept = [dict(e) for e in entries if e is not header]
    for e in kept:
        is_boss = norm(e['name']) in BOSS_KEYS or norm(e['slug']) in BOSS_KEYS
        kind = 'boss-arena' if is_boss else 'friend-area'
        if e['kind'] and e['kind'] != kind:
            raise CatalogueError(f'{e["slug"]}: catalogue says {e["kind"]}, name says {kind}')
        e['kind'] = kind
        if not SLUG_RE.match(e['slug']):
            raise CatalogueError(f'{e["slug"]!r} is not a kebab-case slug')
        if not e['group']:
            raise CatalogueError(f'{e["slug"]}: no group')
    slugs = [e['slug'] for e in kept]
    dupes = sorted({s for s in slugs if slugs.count(s) > 1})
    if dupes:
        raise CatalogueError(f'duplicate slugs: {dupes}')
    found = {k: sum(1 for e in kept if e['kind'] == k) for k in EXPECTED}
    if found != EXPECTED:
        matched = sorted(e['name'] for e in kept if e['kind'] == 'boss-arena')
        raise CatalogueError(f'expected {EXPECTED}, found {found}; boss names matched: {matched}')
    return kept, header


# ── edges ────────────────────────────────────────────────────────────────────

def _uniform_letterbox(pixels):
    """`pixels` is the RGBA bytes of one edge line: one near-black or clear colour?"""
    first = pixels[:4]
    if pixels != first * (len(pixels) // 4):
        return False
    r, g, b, a = first
    return a == 0 or max(r, g, b) <= LETTERBOX_MAX_CHANNEL


def letterbox_box(img):
    """Auto trim box (x0, y0, x1, y1) plus notes. Never more than MAX_AUTO_TRIM a side."""
    x0, y0, x1, y1 = 0, 0, img.width, img.height
    notes = []

    def row(y):
        return img.row(y)[x0 * 4:x1 * 4]

    def col(x):
        return img.column(x)[y0 * 4:y1 * 4]

    changed = True
    while changed and x1 - x0 > 1 and y1 - y0 > 1:
        changed = False
        if _uniform_letterbox(row(y0)):
            y0 += 1
            changed = True
        if y1 - y0 > 1 and _uniform_letterbox(row(y1 - 1)):
            y1 -= 1
            changed = True
        if _uniform_letterbox(col(x0)):
            x0 += 1
            changed = True
        if x1 - x0 > 1 and _uniform_letterbox(col(x1 - 1)):
            x1 -= 1
            changed = True

    limit_x = int(img.width * MAX_AUTO_TRIM)
    limit_y = int(img.height * MAX_AUTO_TRIM)
    for side, amount, limit in (('top', y0, limit_y), ('bottom', img.height - y1, limit_y),
                                ('left', x0, limit_x), ('right', img.width - x1, limit_x)):
        if amount > limit:
            notes.append(f'REVIEW: {side} edge is {amount}px of flat black/clear (> {MAX_AUTO_TRIM:.0%}); left uncropped')
            if side == 'top':
                y0 = 0
            elif side == 'bottom':
                y1 = img.height
            elif side == 'left':
                x0 = 0
            else:
                x1 = img.width
        elif amount:
            notes.append(f'trimmed {amount}px flat letterbox from the {side}')
    return (x0, y0, x1, y1), notes


def dark_bands(img):
    """Edge bands that are mostly near-black but NOT uniform (a UI bar with text?)."""
    def dark_share(y):
        line = img.row(y)
        dark = sum(1 for i in range(0, len(line), 4)
                   if max(line[i], line[i + 1], line[i + 2]) <= 40 and line[i + 3] > 0)
        return dark / img.width

    found = []
    for side, ys in (('top', range(img.height)), ('bottom', range(img.height - 1, -1, -1))):
        n = 0
        for y in ys:
            if dark_share(y) < DARK_BAND_SHARE:
                break
            n += 1
        if n >= DARK_BAND_MIN_ROWS:
            found.append(f'REVIEW: {n}-row dark band at the {side} (UI bar?) — crop it in crops.json if it is not scenery')
    return found


def load_crops(path):
    if not path or not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as f:
        crops = json.load(f)
    return {k: v for k, v in crops.items() if not k.startswith('_')}


def normalise(img, slug, crops):
    """Apply the reviewed crop if there is one, else the auto letterbox trim."""
    if slug in crops:
        c = crops[slug]
        box = (c['x'], c['y'], c['x'] + c['w'], c['y'] + c['h'])
        notes = [f'crops.json: {box} — {c.get("why", "no reason given")}']
    else:
        box, notes = letterbox_box(img)
    if box != (0, 0, img.width, img.height):
        img = img.crop(*box)
    return img, box, notes


def pixel_hash(img):
    h = hashlib.sha256(f'{img.width}x{img.height}:'.encode())
    h.update(bytes(img.rgba))
    return h.hexdigest()


# ── districts ────────────────────────────────────────────────────────────────

def district_paintings(district_dir, cdn):
    """{pixel hash: (key, file sha256, image)} for the live district paintings."""
    out = {}
    for name in DISTRICT_PAINTINGS:
        key = f'{DISTRICT_PREFIX}/{name}.png'
        if district_dir:
            path = os.path.join(district_dir, f'{name}.png')
            if not os.path.exists(path):
                raise FileNotFoundError(f'{path} (needed to dedupe against {key})')
            with open(path, 'rb') as f:
                blob = f.read()
        else:
            req = urllib.request.Request(f'{cdn}/{key}', headers={'User-Agent': 'zone-paintings/1'})
            with urllib.request.urlopen(req, timeout=30) as res:
                blob = res.read()
        img = pngio.decode(blob)
        out[pixel_hash(img)] = (key, hashlib.sha256(blob).hexdigest(), img)
    return out


# ── build ────────────────────────────────────────────────────────────────────

def build(inbox, staging, *, district_dir=None, cdn=DEFAULT_CDN, skip_districts=False,
          crops_path=None, report_path=None, sheet_path=None, log=print):
    entries, header = classify(load_catalogue(inbox))
    crops = load_crops(crops_path)
    unknown = sorted(set(crops) - {e['slug'] for e in entries})
    if unknown:
        raise CatalogueError(f'crops.json names unknown slugs: {unknown}')
    log(f'dropped index {header["index"]}: {header["file"]} ({header["name"]!r}) — section header, not art')

    districts = {} if skip_districts else district_paintings(district_dir, cdn)
    out_dir = os.path.join(staging, ZONE_PREFIX)
    os.makedirs(out_dir, exist_ok=True)

    seen = {}  # pixel hash -> manifest entry that owns the file
    zones = []
    report = []
    pictures = {}  # manifest `image` key -> pixels, for the contact sheet
    for e in entries:
        with open(os.path.join(inbox, e['file']), 'rb') as f:
            src = pngio.decode(f.read())
        img, box, notes = normalise(src, e['slug'], crops)
        ph = pixel_hash(img)
        zone = {
            'slug': e['slug'], 'name': e['name'], 'group': e['group'], 'kind': e['kind'],
            'image': f'{ZONE_PREFIX}/{e["slug"]}.png',
            'width': img.width, 'height': img.height, 'sha256': None, 'source': e['source'],
        }
        if ph in districts:
            key, sha, district = districts[ph]
            zone.update(image=key, sha256=sha, reuses=key)
            pictures[key] = district
            notes.append(f'pixel-identical to {key}: reusing it, not staged')
        elif ph in seen:
            owner = seen[ph]
            zone.update(image=owner['image'], sha256=owner['sha256'], duplicate_of=owner['slug'])
            notes.append(f'pixel-identical to {owner["slug"]}: reusing its file, not staged')
        else:
            blob = pngio.write(os.path.join(out_dir, f'{e["slug"]}.png'), img)
            zone['sha256'] = hashlib.sha256(blob).hexdigest()
            seen[ph] = zone
            pictures[zone['image']] = img
        zones.append(zone)
        report.append({'slug': e['slug'], 'file': e['file'], 'source_mode': src.source_mode,
                       'source_size': [src.width, src.height], 'box': list(box),
                       'pixel_sha256': ph, 'notes': notes + dark_bands(src)})
        log(f'{e["slug"]:32} {src.source_mode:6} {src.width}x{src.height} -> {img.width}x{img.height}'
            + ''.join(f'\n    {n}' for n in report[-1]['notes']))

    manifest = {
        'version': '1.0',
        'category': 'zone',
        'count': len(zones),
        'source': 'Pokémon Mystery Dungeon: Red/Blue Rescue Team (Nintendo / Spike Chunsoft / '
                  'The Pokémon Company) scene captures, via an imgur album; licence status: '
                  'release-blockers ticket #2026',
        'zones': zones,
    }
    with open(os.path.join(out_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write('\n')

    pipeline_root = os.path.dirname(os.path.abspath(staging))
    report_path = report_path or os.path.join(pipeline_root, 'reports', 'zone-paintings.json')
    sheet_path = sheet_path or os.path.join(pipeline_root, 'sheets', 'zone-paintings.png')
    for p in (report_path, sheet_path):
        os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(report_path, 'w', encoding='utf-8') as f:
        json.dump({'generated': datetime.date.today().isoformat(), 'dropped': header,
                   'entries': report}, f, indent=2, ensure_ascii=False)
        f.write('\n')
    write_contact_sheet(zones, pictures, sheet_path, staging)
    log(f'{len(zones)} zones, {len(seen)} files staged under {out_dir}')
    log(f'report: {report_path}\nsheet:  {sheet_path} (+ .html)')
    return manifest


# ── contact sheet ────────────────────────────────────────────────────────────

SHEET_COLS = 6
THUMB_W, THUMB_H = 276, 248  # half of the largest capture; nearest-neighbour, preview only
LABEL_H = 34
PAD = 6
BG = (24, 24, 32, 255)
KIND_COLOUR = {'friend-area': (120, 200, 120, 255), 'boss-arena': (230, 110, 90, 255)}


def _thumb(img):
    step = max(1, -(-img.width // THUMB_W), -(-img.height // THUMB_H))
    w, h = img.width // step, img.height // step
    out = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            s = ((y * step) * img.width + x * step) * 4
            out[(y * w + x) * 4:(y * w + x) * 4 + 4] = img.rgba[s:s + 4]
    return pngio.Image(w, h, out)


def _blit(dst, src, ox, oy):
    for y in range(src.height):
        d = ((oy + y) * dst.width + ox) * 4
        s = y * src.width * 4
        for x in range(src.width):
            px = src.rgba[s + x * 4:s + x * 4 + 4]
            if px[3]:
                dst.rgba[d + x * 4:d + x * 4 + 4] = px


def write_contact_sheet(zones, pictures, path, staging):
    cell_w, cell_h = THUMB_W + PAD * 2, THUMB_H + LABEL_H + PAD * 2
    rows = -(-len(zones) // SHEET_COLS)
    sheet = pngio.Image(cell_w * SHEET_COLS, cell_h * rows, bytearray(BG) * (cell_w * SHEET_COLS * cell_h * rows))
    for i, z in enumerate(zones):
        cx, cy = (i % SHEET_COLS) * cell_w + PAD, (i // SHEET_COLS) * cell_h + PAD
        t = _thumb(pictures[z['image']])
        _blit(sheet, t, cx + (THUMB_W - t.width) // 2, cy + (THUMB_H - t.height) // 2)
        same = z.get('reuses') or z.get('duplicate_of')
        sheetfont.draw(sheet, cx, cy + THUMB_H + 4, f'{i + 1:02d} {z["name"]}', (240, 240, 240, 255),
                       scale=2, max_width=THUMB_W)
        sheetfont.draw(sheet, cx, cy + THUMB_H + 22, f'{z["group"]} {z["width"]}x{z["height"]}'
                       + (f' = {same}' if same else ''), KIND_COLOUR[z['kind']], max_width=THUMB_W)
    pngio.write(path, sheet, fast=True)

    rel = os.path.relpath(os.path.join(staging), os.path.dirname(path))
    cells = []
    for i, z in enumerate(zones):
        src = z['image'] if z['image'].startswith(ZONE_PREFIX) else f'{DEFAULT_CDN}/{z["image"]}'
        src = f'{rel}/{src}' if not src.startswith('http') else src
        extra = ''.join(f'<br>{k}: {html.escape(z[k])}' for k in ('reuses', 'duplicate_of') if k in z)
        cells.append(
            f'<figure class="{z["kind"]}"><img src="{html.escape(src)}" alt="">'
            f'<figcaption>{i + 1:02d} <b>{html.escape(z["name"])}</b> <code>{z["slug"]}</code><br>'
            f'{html.escape(z["group"])} · {z["kind"]} · {z["width"]}×{z["height"]} · imgur {html.escape(z["source"] or "?")}'
            f'{extra}</figcaption></figure>')
    with open(os.path.splitext(path)[0] + '.html', 'w', encoding='utf-8') as f:
        f.write('<!doctype html><meta charset="utf-8"><title>Zone paintings</title><style>'
                'body{background:#181820;color:#eee;font:13px system-ui;display:flex;flex-wrap:wrap;gap:12px}'
                'figure{margin:0;width:280px}img{max-width:276px;image-rendering:pixelated}'
                '.boss-arena figcaption b{color:#e66e5a}.friend-area figcaption b{color:#78c878}</style>'
                + ''.join(cells) + '\n')


# ── inspect ──────────────────────────────────────────────────────────────────

def inspect(inbox, log=print):
    entries = load_catalogue(inbox)
    for e in entries:
        with open(os.path.join(inbox, e['file']), 'rb') as f:
            img = pngio.decode(f.read())
        box, notes = letterbox_box(img)
        flag = '' if e['index'] != SECTION_HEADER_INDEX else '  <- section header (dropped)'
        log(f'{e["index"]:3} {e["file"]:40} {img.source_mode:6} {img.width}x{img.height} '
            f'auto-box={box} group={e["group"]!r}{flag}'
            + ''.join(f'\n      {n}' for n in notes + dark_bands(img)))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    p_in = sub.add_parser('inspect', help='report edges per image; writes nothing')
    p_in.add_argument('--inbox', required=True)
    p_b = sub.add_parser('build', help='normalise, dedupe, stage, write manifest + sheet')
    p_b.add_argument('--inbox', required=True)
    p_b.add_argument('--staging', required=True, help='pipeline/staging (the CDN layout root)')
    p_b.add_argument('--district-dir', help='local copies of the 7 feature/district paintings (default: fetch from --cdn)')
    p_b.add_argument('--cdn', default=DEFAULT_CDN)
    p_b.add_argument('--skip-districts', action='store_true', help='offline: do not dedupe against feature/district')
    p_b.add_argument('--crops', default=os.path.join(HERE, 'crops.json'))
    p_b.add_argument('--report')
    p_b.add_argument('--sheet')
    args = ap.parse_args(argv)
    if args.cmd == 'inspect':
        inspect(args.inbox)
    else:
        build(args.inbox, args.staging, district_dir=args.district_dir, cdn=args.cdn,
              skip_districts=args.skip_districts, crops_path=args.crops,
              report_path=args.report, sheet_path=args.sheet)


if __name__ == '__main__':
    main()
