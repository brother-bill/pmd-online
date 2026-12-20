"""
Square v5's sprite atlas: every object, window and plant sheet of an export
folder packed into ONE png, beside the contract on the CDN.

Why: v5 is built from its art contract (`square-v5.json`), and the contract
names one png per sprite - 65 objects, 16 windows, 191 plants. Loading those
as they are is ~272 requests on every cold page, each its own trip through
Cloudflare to R2, and the square's entry waits on the slowest of them (the
e2e suite saw them take 1-50 s when the edge revalidated, run 40047409163).
With the atlas the client makes two requests (`atlas/square-v5-atlas.json`
and the png it names) and draws every sprite from one texture.

The client only trusts an atlas cut from the contract it is reading: the
index carries `meta.contract`, the FNV-1a 32 of the contract's bytes (a UTF-8
BOM excluded), and `square-painting.service.ts` compares it with the contract
it fetched. A contract re-exported without re-running this falls back to the
per-sheet pngs (slow, never wrong). Re-run it after ANY upload to the folder,
sheets included: a sheet changed under an unchanged contract is not detected.

Usage, from apps/pmd-online (the folder is a local copy of the export, the
CDN's `feature/hub-world/square-v5/`):

    ${PYTHON:-python3} scripts/square_v5_atlas.py ./v5

which writes `./v5/atlas/` (the png and the fixed-name index a local
`?square-v5-base=` folder is read by). To publish, stage the folder for the
CDN with hashed names:

    ${PYTHON:-python3} scripts/square_v5_atlas.py ./v5 \
        --stage ~/pokemon-assets/pipeline/staging/feature/hub-world/square-v5

and plan and upload that directory (`cdn.plan` / `cdn.upload`, the
operator's step in the private asset-publishing runbook). No purge is ever
needed for the contract or the atlas (owner 2026-12-19, #7222).

Hashed names. Cloudflare keeps one cached copy of a URL per `Origin` header
for up to 30 days, and a purge of the bare URL missed the game's copy of the
overwritten contract and index (the guild stairway, 2026-12-18/19). So
`--stage` copies every file of the export EXCEPT the fixed `square-v5.json`
and `atlas/square-v5-atlas.json`, and adds:

- `square-v5.<fnv>.json`: the contract, named by its fingerprint (the FNV
  the index's `meta.contract` carries, a BOM excluded);
- `atlas/square-v5-atlas.<fnv>.json`: the index, named by its own FNV;
- `manifest.json`: `{"contract": ..., "atlas": ...}`, the one key that is
  overwritten. The game asks for it with a query that changes every minute
  (`square-v5-manifest.ts`), so no cache keeps it longer; `cdn-upload.sh`
  replaces it without `replace=true`, never purges it, uploads it after
  everything it names, and refuses to overwrite a hashed key.

Old hashed files stay in the bucket (cdn.upload never deletes), so a client
still holding the previous manifest finds what it names. The fixed names on
the CDN are frozen at their last upload, for builds from before the manifest.

The png's name carries its own FNV too (`square-v5-atlas-<fnv>.png`, a dash,
on the CDN's immutable list), so a repack never meets a stale copy.

Each frame is the sheet's pixels exactly, extruded by `EXTRUDE` px (its edge
pixels repeated outward) so a sample just past a frame's edge reads what a
lone texture's clamp-to-edge would have. The script re-reads every frame from
the packed image and refuses to write an atlas that differs from a sheet.

Needs Pillow (`pip install pillow`).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from dataclasses import dataclass

from PIL import Image

CONTRACT = 'square-v5.json'
ATLAS_DIR = 'atlas'
INDEX = 'square-v5-atlas.json'
#: The manifest naming the hashed contract and index (`square-v5-manifest.ts`).
MANIFEST = 'manifest.json'
#: The names the CDN keeps frozen once hashed names ship: never staged.
FIXED_NAMES = (CONTRACT, f'{ATLAS_DIR}/{INDEX}')
#: Which contract lists hold one sheet per row.
SHEET_LISTS = ('objects', 'windows', 'plants')
#: Edge pixels repeated outward around each frame.
EXTRUDE = 2
#: The atlas's width; a sheet wider than this widens it.
WIDTH = 1024
#: The largest texture side every WebGL device this game targets accepts.
MAX_SIDE = 4096


def fnv1a32(data: bytes) -> str:
    """FNV-1a, 32-bit, as 8 hex digits. `square-v5-atlas.ts` computes the same."""
    h = 0x811C9DC5
    for byte in data:
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f'{h:08x}'


def contract_fingerprint(raw: bytes) -> str:
    """The contract's FNV, over its bytes as the browser's `Response.text()` sees them (no BOM)."""
    if raw.startswith(b'\xef\xbb\xbf'):
        raw = raw[3:]
    return fnv1a32(raw)


def contract_sheets(contract: dict) -> list[str]:
    """Every sheet path the contract's object, window and plant rows name, once each, in order."""
    seen: dict[str, None] = {}
    for key in SHEET_LISTS:
        rows = contract.get(key)
        if not isinstance(rows, list):
            continue
        for row in rows:
            sheet = row.get('sheet') if isinstance(row, dict) else None
            if isinstance(sheet, str) and sheet and not sheet.startswith('data:'):
                seen.setdefault(sheet.lstrip('/'), None)
    return list(seen)


@dataclass
class Placement:
    sheet: str
    w: int
    h: int
    x: int = 0
    y: int = 0


def shelf_pack(items: list[Placement], width: int, pad: int) -> int:
    """Place `items` in rows of `width`, tallest first; returns the height used. Mutates x, y."""
    order = sorted(items, key=lambda p: (-p.h, -p.w, p.sheet))
    x = y = row_h = 0
    for item in order:
        cell_w, cell_h = item.w + 2 * pad, item.h + 2 * pad
        if cell_w > width:
            raise ValueError(f'{item.sheet} is {item.w}px wide; the atlas is {width}')
        if x + cell_w > width:
            y += row_h
            x = row_h = 0
        item.x, item.y = x + pad, y + pad
        x += cell_w
        row_h = max(row_h, cell_h)
    return y + row_h


def extrude(atlas: Image.Image, sheet: Image.Image, x: int, y: int, pad: int) -> None:
    """Paste `sheet` at (x, y) and repeat its edge pixels `pad` px outward."""
    w, h = sheet.size
    atlas.paste(sheet, (x, y))
    for i in range(1, pad + 1):
        atlas.paste(sheet.crop((0, 0, w, 1)), (x, y - i))
        atlas.paste(sheet.crop((0, h - 1, w, h)), (x, y + h - 1 + i))
    for i in range(1, pad + 1):
        atlas.paste(atlas.crop((x, y - pad, x + 1, y + h + pad)), (x - i, y - pad))
        atlas.paste(atlas.crop((x + w - 1, y - pad, x + w, y + h + pad)), (x + w - 1 + i, y - pad))


def pack(folder: str) -> dict:
    """Pack `folder`'s sheets; writes `atlas/` in it and returns the index."""
    with open(os.path.join(folder, CONTRACT), 'rb') as f:
        raw = f.read()
    contract = json.loads(raw.decode('utf-8-sig'))
    sheets = contract_sheets(contract)
    images: dict[str, Image.Image] = {}
    missing: list[str] = []
    for sheet in sheets:
        path = os.path.join(folder, sheet)
        if not os.path.isfile(path):
            missing.append(sheet)
            continue
        images[sheet] = Image.open(path).convert('RGBA')
    if missing:
        raise FileNotFoundError(f'{len(missing)} sheet(s) the contract names are not in {folder}: {missing[:5]}')

    placements = [Placement(sheet, *images[sheet].size) for sheet in sheets]
    width = max([WIDTH] + [p.w + 2 * EXTRUDE for p in placements])
    height = shelf_pack(placements, width, EXTRUDE)
    if width > MAX_SIDE or height > MAX_SIDE:
        raise ValueError(f'atlas {width}x{height} is over {MAX_SIDE}px; split it before shipping')

    atlas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    for p in placements:
        extrude(atlas, images[p.sheet], p.x, p.y, EXTRUDE)
    for p in placements:
        if atlas.crop((p.x, p.y, p.x + p.w, p.y + p.h)).tobytes() != images[p.sheet].tobytes():
            raise AssertionError(f'{p.sheet} did not survive packing')

    os.makedirs(os.path.join(folder, ATLAS_DIR), exist_ok=True)
    tmp = os.path.join(folder, ATLAS_DIR, '.atlas.png')
    atlas.save(tmp, optimize=True)
    with open(tmp, 'rb') as f:
        png_name = f'square-v5-atlas-{fnv1a32(f.read())}.png'
    os.replace(tmp, os.path.join(folder, ATLAS_DIR, png_name))
    index = {
        'frames': {
            # Phaser's JSON-hash atlas: an untrimmed, unrotated frame needs only its rect.
            p.sheet: {'frame': {'x': p.x, 'y': p.y, 'w': p.w, 'h': p.h}}
            for p in sorted(placements, key=lambda p: sheets.index(p.sheet))
        },
        'meta': {
            'app': 'pmd-online scripts/square_v5_atlas.py',
            'image': png_name,
            'size': {'w': width, 'h': height},
            'scale': '1',
            'contract': contract_fingerprint(raw),
        },
    }
    with open(os.path.join(folder, ATLAS_DIR, INDEX), 'w', encoding='utf-8') as f:
        json.dump(index, f, separators=(',', ':'))
    return index


def hashed_name(path: str, fnv: str) -> str:
    """`dir/name.ext` as `dir/name.<fnv>.ext`."""
    stem, ext = os.path.splitext(path)
    return f'{stem}.{fnv}{ext}'


def _write_bytes(path: str, data: bytes) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)


def stage(folder: str, dest: str, index: dict) -> dict:
    """
    Copy `folder` (already packed) into `dest`, the CDN's
    `feature/hub-world/square-v5/` as staged, with the contract and the index
    under hashed names and `manifest.json` naming them. Returns the manifest.
    """
    src_real, dest_real = os.path.realpath(folder), os.path.realpath(dest)
    if os.path.commonpath([src_real, dest_real]) in (src_real, dest_real):
        raise ValueError(f'{dest} and {folder} must be apart: neither may hold the other')
    image = f"{ATLAS_DIR}/{index['meta']['image']}"
    skip = set(FIXED_NAMES) | {MANIFEST}
    copied = 0
    for top, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.'))
        for name in sorted(files):
            rel = os.path.relpath(os.path.join(top, name), folder).replace(os.sep, '/')
            if name.startswith('.') or rel in skip:
                continue
            # Packs from earlier runs: only the one the index names goes up.
            if rel.startswith(f'{ATLAS_DIR}/') and rel != image:
                continue
            target = os.path.join(dest, rel)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            shutil.copyfile(os.path.join(top, name), target)
            copied += 1

    with open(os.path.join(folder, CONTRACT), 'rb') as f:
        contract_raw = f.read()
    with open(os.path.join(folder, ATLAS_DIR, INDEX), 'rb') as f:
        index_raw = f.read()
    contract_name = hashed_name(CONTRACT, contract_fingerprint(contract_raw))
    index_name = hashed_name(f'{ATLAS_DIR}/{INDEX}', fnv1a32(index_raw))
    _write_bytes(os.path.join(dest, contract_name), contract_raw)
    _write_bytes(os.path.join(dest, index_name), index_raw)
    manifest = {'contract': contract_name, 'atlas': index_name}
    # Last, so a staged folder never names a file it lacks.
    _write_bytes(os.path.join(dest, MANIFEST), json.dumps(manifest, separators=(',', ':')).encode())

    frozen = [name for name in FIXED_NAMES if os.path.exists(os.path.join(dest, name))]
    if frozen:
        print(f'warning: {dest} still holds {", ".join(frozen)}. The CDN keeps those names frozen now; '
              'delete them from staging unless the bucket already holds exactly these bytes, '
              'or cdn.plan will offer to replace them.', file=sys.stderr)
    print(f'staged {copied} files + {contract_name}, {index_name}, {MANIFEST} -> {dest}')
    return manifest


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', help="a local copy of the export (the CDN's feature/hub-world/square-v5/)")
    parser.add_argument('--stage', metavar='DIR', help='also stage the folder for the CDN in DIR, with hashed names')
    args = parser.parse_args(argv[1:])
    index = pack(args.folder)
    meta = index['meta']
    print(f"{len(index['frames'])} sheets -> {ATLAS_DIR}/{meta['image']} "
          f"({meta['size']['w']}x{meta['size']['h']}), contract {meta['contract']}")
    if args.stage:
        stage(args.folder, args.stage, index)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
