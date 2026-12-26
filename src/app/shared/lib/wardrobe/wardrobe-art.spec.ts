import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { ACCESSORIES, ACCESSORY_ART_BOX, ACCESSORY_PALETTE, wardrobeKey } from '../../config/accessories.config';
import {
    areaDownscale,
    convertWardrobeArt,
    cropImage,
    decodePng,
    fitSize,
    nearestSymbol,
    quantiseToPalette,
    trimImage,
    trimRows,
} from './wardrobe-art';
import type { RgbaImage } from './wardrobe-art';
import { WARDROBE_SOURCES, kebab } from './wardrobe-sources';

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;

/** The app directory, whichever root vitest was started from. */
const APP = ['.', 'apps/pmd-online']
    .map(rel => join(nodeProcess?.cwd() ?? '', rel))
    .find(dir => existsSync(join(dir, 'docs/art/wardrobe-src'))) ?? '';
const SOURCE_DIR = join(APP, 'docs/art/wardrobe-src');

const inflate = (data: Uint8Array) => new Uint8Array(inflateSync(data));

/** A minimal PNG writer, so the decoder is tested on bytes this spec controls. */
function encodePng(width: number, height: number, colourType: number, scanlines: number[][], extra: [string, number[]][] = []): Uint8Array {
    const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (bytes: Uint8Array) => {
        let c = 0xffffffff;
        for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Uint8Array) => {
        const out = new Uint8Array(12 + data.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, data.length);
        out.set([...type].map(ch => ch.charCodeAt(0)), 4);
        out.set(data, 8);
        view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
        return out;
    };
    const header = new Uint8Array(13);
    new DataView(header.buffer).setUint32(0, width);
    new DataView(header.buffer).setUint32(4, height);
    header.set([8, colourType, 0, 0, 0], 8);
    const parts = [
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        ...extra.map(([type, data]) => chunk(type, new Uint8Array(data))),
        chunk('IDAT', new Uint8Array(deflateSync(new Uint8Array(scanlines.flat())))),
        chunk('IEND', new Uint8Array(0)),
    ];
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    parts.reduce((at, part) => { bytes.set(part, at); return at + part.length; }, 0);
    return bytes;
}

/** An RGBA image from ASCII rows: `#` black, `R` red, `W` white, `.` transparent. */
function image(rows: string[]): RgbaImage {
    const colours: Record<string, number[]> = { '#': [0, 0, 0, 255], R: [230, 30, 40, 255], W: [255, 255, 255, 255], '.': [0, 0, 0, 0] };
    return {
        width: rows[0].length,
        height: rows.length,
        data: new Uint8Array(rows.flatMap(row => [...row].flatMap(ch => colours[ch]))),
    };
}

const quantise = { palette: ACCESSORY_PALETTE, outline: '0' };

describe('wardrobe art converter — PNG decoding', () => {
    it('reverses every scanline filter of an RGBA image', () => {
        // 2x5 RGBA, one row per filter type 0–4. The filtered bytes are what
        // an encoder would write for these pixels; the decoder must undo each.
        const pixels = [
            [10, 20, 30, 255, 40, 50, 60, 128],
            [11, 21, 31, 255, 41, 51, 61, 128],
            [12, 22, 32, 255, 42, 52, 62, 128],
            [13, 23, 33, 255, 43, 53, 63, 128],
            [14, 24, 34, 255, 44, 54, 64, 128],
        ];
        const paeth = (a: number, b: number, c: number) => {
            const p = a + b - c;
            const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
            return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        };
        const scanlines = pixels.map((row, y) => {
            const up = (x: number) => (y > 0 ? pixels[y - 1][x] : 0);
            const left = (x: number) => (x >= 4 ? row[x - 4] : 0);
            const corner = (x: number) => (x >= 4 && y > 0 ? pixels[y - 1][x - 4] : 0);
            const predict = [() => 0, left, up, (x: number) => (left(x) + up(x)) >> 1,
                (x: number) => paeth(left(x), up(x), corner(x))][y];
            return [y, ...row.map((value, x) => (value - predict(x) + 256) & 0xff)];
        });
        const decoded = decodePng(encodePng(2, 5, 6, scanlines), inflate);
        expect([decoded.width, decoded.height]).toEqual([2, 5]);
        expect([...decoded.data]).toEqual(pixels.flat());
    });

    it('expands indexed colour through PLTE and tRNS, and RGB to opaque', () => {
        const indexed = decodePng(encodePng(2, 1, 3, [[0, 1, 0]], [
            ['PLTE', [255, 0, 0, 0, 0, 255]],
            ['tRNS', [0]],
        ]), inflate);
        expect([...indexed.data]).toEqual([0, 0, 255, 255, 255, 0, 0, 0]);
        const rgb = decodePng(encodePng(1, 1, 2, [[0, 1, 2, 3]]), inflate);
        expect([...rgb.data]).toEqual([1, 2, 3, 255]);
    });

    it('unpacks 1/2/4-bit indexed and greyscale rows, the CDN objects/ sheets among them', () => {
        // Byte 24 is IHDR's bit depth; the decoder does not check CRCs.
        const packed = (png: Uint8Array, depth: number) => { png[24] = depth; return png; };
        // Three 4-bit indices (0, 1, 2) in two bytes, then the same row by the Up filter.
        const indexed = decodePng(packed(encodePng(3, 2, 3, [[0, 0x01, 0x20], [2, 0, 0]], [
            ['PLTE', [255, 0, 0, 0, 255, 0, 0, 0, 255]],
            ['tRNS', [0]],
        ]), 4), inflate);
        const row = [255, 0, 0, 0, 0, 255, 0, 255, 0, 0, 255, 255];
        expect([...indexed.data]).toEqual([...row, ...row]);
        // 2-bit grey 3 of 3 is white, 1 of 3 a third of the way up.
        const grey = decodePng(packed(encodePng(2, 1, 0, [[0, 0b11010000]]), 2), inflate);
        expect([...grey.data]).toEqual([255, 255, 255, 255, 85, 85, 85, 255]);
    });

    it('refuses what it does not decode instead of guessing', () => {
        expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), inflate)).toThrow(/not a PNG/);
        const sixteenBit = encodePng(1, 1, 6, [[0, 0, 0, 0, 0, 0, 0, 0, 0]]);
        sixteenBit[24] = 16;
        expect(() => decodePng(sixteenBit, inflate)).toThrow(/unsupported/);
    });

    it('reads a real source icon at its 16x16 size', () => {
        const art = decodePng(new Uint8Array(readFileSync(join(SOURCE_DIR, 'Wear_Crown.None.png'))), inflate);
        expect([art.width, art.height]).toEqual([16, 16]);
        expect(trimImage(art).width).toBeLessThan(16);
    });
});

describe('wardrobe art converter — trim, scale, palette', () => {
    it('trims to the drawn pixels, and a blank image to nothing', () => {
        const trimmed = trimImage(image(['....', '.R#.', '.#..', '....']));
        expect([trimmed.width, trimmed.height]).toEqual([2, 2]);
        expect(quantiseToPalette(trimmed, quantise)).toEqual(['50', '0.']);
        expect(trimImage(image(['..', '..'])).width).toBe(0);
        expect(trimRows(['....', '.0..', '..5.', '....'])).toEqual(['0.', '.5']);
        expect(trimRows(['..'])).toEqual([]);
    });

    it('crops the trimmed art, clamped to it', () => {
        const art = image(['RR##', 'RR##']);
        expect(quantiseToPalette(cropImage(art, { x: 2, y: 0, width: 9, height: 1 }), quantise)).toEqual(['00']);
    });

    it('maps every palette colour to itself, a bright red to the rose, and black to the outline', () => {
        for (const [symbol, hex] of Object.entries(ACCESSORY_PALETTE)) {
            const value = parseInt(hex.slice(1), 16);
            expect(nearestSymbol([value >> 16, (value >> 8) & 0xff, value & 0xff], ACCESSORY_PALETTE)).toBe(symbol);
        }
        // Plain RGB distance picks the dark maroon 4 for this; a red hat is rose.
        expect(nearestSymbol([230, 30, 40], ACCESSORY_PALETTE)).toBe('5');
        // The source's pure black outline is drawn in the palette's outline 0, not 9.
        expect(quantiseToPalette(image(['#R']), quantise)).toEqual(['05']);
    });

    it('area-averages instead of sampling, and a transparent neighbour never darkens a colour', () => {
        const half = areaDownscale(image(['RW', '..']), 1, 1);
        expect(half.data[3]).toBe(128);
        expect([...half.data.subarray(0, 3)]).toEqual([243, 143, 148]);
        // 3 → 2 straddles the middle column: each target pixel is 1.5 source
        // pixels wide, so the black one is split half-and-half between them.
        const third = areaDownscale(image(['R#W']), 2, 1);
        expect([...third.data.subarray(0, 3)]).toEqual([153, 20, 27]);
        expect([...third.data.subarray(4, 7)]).toEqual([170, 170, 170]);
    });

    it('keeps a 1px outline through a 2x downscale without inking the fill', () => {
        const ring = [
            '########',
            '#RRRRRR#',
            '#RRRRRR#',
            '#RRRRRR#',
            '#RRRRRR#',
            '#RRRRRR#',
            '#RRRRRR#',
            '########',
        ];
        // A plain average blends the outline into the fill: no pixel is
        // outline any more, the edge is a muddy maroon.
        expect(quantiseToPalette(areaDownscale(image(ring), 4, 4), quantise).join('|'))
            .not.toContain('0');
        // Tracked apart, an edge pixel is half outline and stays outline, and
        // the inside — no outline at all — stays red.
        expect(convertWardrobeArt(image(ring), { ...quantise, maxWidth: 4, maxHeight: 4 }))
            .toEqual(['0000', '0550', '0550', '0000']);
    });

    it('fits the art inside the slot box with its own aspect, never upscaling', () => {
        expect(fitSize(16, 8, 11, 6)).toEqual({ width: 11, height: 6 });
        expect(fitSize(16, 16, 11, 9)).toEqual({ width: 9, height: 9 });
        expect(fitSize(6, 14, 9, 9)).toEqual({ width: 4, height: 9 });
        expect(fitSize(5, 4, 11, 9)).toEqual({ width: 5, height: 4 });
    });
});

describe('wardrobe source art → ACCESSORIES', () => {
    it('has a WARDROBE_SOURCES row for every source PNG, and a PNG for every row', () => {
        const files = readdirSync(SOURCE_DIR).filter(name => name.endsWith('.png'));
        expect(files.map(name => /^Wear_(.+)\.None\.png$/.exec(name)?.[1]).sort())
            .toEqual(WARDROBE_SOURCES.map(piece => piece.source).sort());
        // 48 from 2026-10-04, ten from crafting v2 and the flower crafts'
        // Bloom Crown (2026-11-18), and the Trial Laurel (2026-12-25).
        expect(WARDROBE_SOURCES).toHaveLength(60);
        expect(kebab('3D_Glasses')).toBe('3d-glasses');
    });

    it('ships every piece exactly as `pnpm run convert:wardrobe-art` prints it from its source', () => {
        for (const piece of WARDROBE_SOURCES) {
            const def = ACCESSORIES.find(row => row.id === piece.id);
            expect(def, piece.id).toBeDefined();
            expect(def!.slot, piece.id).toBe(piece.slot);
            const box = ACCESSORY_ART_BOX[piece.slot];
            const art = decodePng(new Uint8Array(readFileSync(join(SOURCE_DIR, `Wear_${piece.source}.None.png`))), inflate);
            expect(def!.pixels, `${piece.id}: re-run pnpm run convert:wardrobe-art ${piece.source}`).toEqual(
                convertWardrobeArt(art, { ...quantise, maxWidth: box.width, maxHeight: box.height, crop: piece.crop }),
            );
        }
    });

    /**
     * Crafting v2's pieces and the flower crafts' Bloom Crown, named in
     * English first (owner, 2026-11-18: new strings go into en.json only). es
     * and ja show the English name until their translation lands; a piece
     * leaves this set when it does.
     */
    const ENGLISH_FIRST = new Set([
        'pecha-scarf-look', 'defense-scarf-look', 'power-band-look', 'special-band-look', 'zinc-band-look',
        'xray-specs-look', 'insomniscope-look', 'guild-badge', 'explorer-hat', 'ribbon-bow', 'bloom-crown',
    ]);

    it('names every piece, and the Wares hint, in all three language packs', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(APP, `public/i18n/${lang}.json`), 'utf8')) as Record<string, unknown>;
            const lookup = (key: string) => key.split('.').reduce<unknown>(
                (node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
            const pieces = ACCESSORIES.filter(def => lang === 'en' || !ENGLISH_FIRST.has(def.id));
            const missing = [...pieces.map(def => wardrobeKey(def.id)), 'story.wardrobe.earn.wares',
                'story.shop.wardrobe.empty', 'story.shop.wardrobe.info', 'story.shop.wardrobe.bought']
                .filter(key => typeof lookup(key) !== 'string' || !lookup(key));
            expect(missing, lang).toEqual([]);
        }
    });
});
