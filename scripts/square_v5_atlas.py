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

Usage, from apps/pmd-online (the folder is a local copy of the export):

    aws s3 sync s3://pmd-online-images/feature/hub-world/square-v5/ ./v5 --profile r2-prod
    ${PYTHON:-python3} scripts/square_v5_atlas.py ./v5
    aws s3 cp ./v5/atlas/ s3://pmd-online-images/feature/hub-world/square-v5/atlas/ --recursive \\
        --profile r2-prod --exclude '*' --include 'square-v5-atlas-*.png' --content-type image/png \\
        --cache-control 'public, max-age=31536000, immutable'
    aws s3 cp ./v5/atlas/square-v5-atlas.json s3://pmd-online-images/feature/hub-world/square-v5/atlas/ \\
        --profile r2-prod --content-type application/json

The png's name carries its own FNV, so it is immutable and a repack never
meets a stale copy in a browser or edge cache; the index keeps one name.

Each frame is the sheet's pixels exactly, extruded by `EXTRUDE` px (its edge
pixels repeated outward) so a sample just past a frame's edge reads what a
lone texture's clamp-to-edge would have. The script re-reads every frame from
the packed image and refuses to write an atlas that differs from a sheet.

Needs Pillow (`pip install pillow`).
"""

from __future__ import annotations

import json
import os
import sys
from dataclasses import dataclass

from PIL import Image

CONTRACT = 'square-v5.json'
ATLAS_DIR = 'atlas'
INDEX = 'square-v5-atlas.json'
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


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    index = pack(argv[1])
    meta = index['meta']
    print(f"{len(index['frames'])} sheets -> {ATLAS_DIR}/{meta['image']} "
          f"({meta['size']['w']}x{meta['size']['h']}), contract {meta['contract']}")
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
