/**
 * Print a wardrobe piece's `pixels` rows from its source PNG
 * (`docs/art/wardrobe-src/Wear_<Piece>.None.png`, 16x16 PixelLab icons).
 *
 * Trim (and the piece's own `crop` in `WARDROBE_SOURCES`) → area-downscale
 * into the slot's `ACCESSORY_ART_BOX` → quantise to `ACCESSORY_PALETTE`, the
 * source's black outline drawn in the palette's outline `0`. The logic is
 * `src/app/shared/lib/wardrobe/wardrobe-art.ts`; `wardrobe-art.spec.ts`
 * re-runs it over every source and fails when a committed row drifts.
 *
 * Run:
 *   pnpm run convert:wardrobe-art              # every piece
 *   pnpm run convert:wardrobe-art Cowboy_Hat   # one or more, by source name
 *   pnpm run convert:wardrobe-art -- --file path/to/any.png hat
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { ACCESSORY_ART_BOX, ACCESSORY_PALETTE } from '../src/app/shared/config/accessories.config.ts';
import type { AccessorySlot } from '../src/app/features/dungeon/lib/dungeon-player/accessory-pose.ts';
import { convertWardrobeArt, decodePng, type CropRect } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import { WARDROBE_SOURCES, type WardrobeSource } from '../src/app/shared/lib/wardrobe/wardrobe-sources.ts';

const SOURCE_DIR = join(import.meta.dirname, '..', 'docs/art/wardrobe-src');

function convert(path: string, slot: AccessorySlot, crop?: CropRect): string[] {
    const image = decodePng(new Uint8Array(readFileSync(path)), data => new Uint8Array(inflateSync(data)));
    const box = ACCESSORY_ART_BOX[slot];
    return convertWardrobeArt(image, {
        palette: ACCESSORY_PALETTE, outline: '0', maxWidth: box.width, maxHeight: box.height, crop,
    });
}

function print(label: string, rows: readonly string[]): void {
    console.log(`// ${label} (${rows[0].length}x${rows.length})`);
    console.log(`pixels: [\n${rows.map(row => `    '${row}',`).join('\n')}\n],`);
}

const args = process.argv.slice(2);
if (args[0] === '--file') {
    const [, path, slot = 'hat'] = args;
    if (!path || !(slot in ACCESSORY_ART_BOX)) {
        console.error('usage: convert-wardrobe-art --file <png> <hat|face|neck>');
        process.exit(1);
    }
    print(path, convert(path, slot as AccessorySlot));
} else {
    const wanted: readonly WardrobeSource[] = args.length
        ? args.map(name => {
            const found = WARDROBE_SOURCES.find(piece => piece.source === name || piece.id === name);
            if (!found) {
                console.error(`unknown piece ${name}; add a row to WARDROBE_SOURCES`);
                process.exit(1);
            }
            return found;
        })
        : WARDROBE_SOURCES;
    for (const piece of wanted) {
        print(`${piece.id} — ${piece.slot}`, convert(join(SOURCE_DIR, `Wear_${piece.source}.None.png`), piece.slot, piece.crop));
    }
}
