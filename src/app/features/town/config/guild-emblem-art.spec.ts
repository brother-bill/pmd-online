import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { GUILD_EMBLEM_COLORS, GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblemColor } from '@singularity/pmd-contracts';
import { decodePng, type RgbaImage } from '../../../shared/lib/wardrobe/wardrobe-art';
import {
    GUILD_EMBLEM_ART_SIZES,
    GUILD_EMBLEM_ART_VALUES,
    GUILD_EMBLEM_BOX,
    GUILD_EMBLEM_COLOR_FILLS,
    GUILD_EMBLEM_KEYS,
    GUILD_EMBLEM_OUTLINE,
    GUILD_EMBLEM_PAIR_MIN_CONTRAST,
    GUILD_EMBLEM_RIM,
    GUILD_EMBLEM_STRIPS,
    GUILD_EMBLEM_SYMBOL_OFFSETS,
    contrastRatio,
    guildEmblemArtSize,
    guildEmblemPairIsLow,
    guildEmblemRamp,
    guildEmblemSymbolOffset,
    type GuildEmblemArtSize,
    type GuildEmblemStripKind,
} from './guild-emblem-art';

/**
 * The guild emblem's art and its checks
 * (`docs/art/orders/2026-12-14-guild-emblem-parts.md`, wiring step 4).
 *
 * The four strips are committed under `src/testing/fixtures/guild-emblem/`,
 * byte for byte the files on the CDN on 2026-12-21 (the owner's approved
 * redraw). A strip redrawn on the CDN is copied here again, and these
 * checks run on it.
 */

const SRC = join(import.meta.dirname, '../../../..');
const FIXTURES = join(SRC, 'testing/fixtures/guild-emblem');
const BRAND = JSON.parse(readFileSync(join(SRC, 'brand.config.json'), 'utf8')) as { game: { backdrops: string[] } };

const decoded = new Map<string, RgbaImage>();

function strip(kind: GuildEmblemStripKind, size: GuildEmblemArtSize): RgbaImage {
    const file = GUILD_EMBLEM_STRIPS[kind][size].replace(/^ui\//, '');
    let image = decoded.get(file);
    if (!image) {
        image = decodePng(new Uint8Array(readFileSync(join(FIXTURES, file))), bytes => new Uint8Array(inflateSync(bytes)));
        decoded.set(file, image);
    }
    return image;
}

function hexAt(image: RgbaImage, x: number, y: number): string | null {
    const at = (y * image.width + x) * 4;
    if (image.data[at + 3] === 0) return null;
    return `#${[0, 1, 2].map(i => image.data[at + i]!.toString(16).padStart(2, '0')).join('')}`;
}

/** A cell's pixel, or null for transparency and anything outside the cell. */
function cellPixel(image: RgbaImage, cell: number, size: number, x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= size || y >= size) return null;
    return hexAt(image, cell * size + x, y);
}

const BODY = new Set<string>(Object.values(GUILD_EMBLEM_KEYS));

describe('the guild emblem strips', () => {
    const cells: Record<GuildEmblemStripKind, number> = { shapes: GUILD_EMBLEM_SHAPES.length, symbols: GUILD_EMBLEM_SYMBOLS.length };

    it.each(GUILD_EMBLEM_ART_SIZES.flatMap(size => (['shapes', 'symbols'] as const).map(kind => [kind, size] as const)))(
        'lays %s at %i px out as one cell a part, in the contract order, with only the five values',
        (kind, size) => {
            const image = strip(kind, size);
            expect([image.width, image.height]).toEqual([size * cells[kind], size]);
            const strays = new Map<string, number>();
            for (let i = 0; i < image.width * image.height; i++) {
                const alpha = image.data[i * 4 + 3]!;
                if (alpha === 0) continue;
                const value = hexAt(image, i % image.width, Math.floor(i / image.width))!;
                const key = alpha === 255 ? value : `${value}@${alpha}`;
                if (!GUILD_EMBLEM_ART_VALUES.includes(key)) strays.set(key, (strays.get(key) ?? 0) + 1);
            }
            // No partial alpha, no anti-aliasing, no hue.
            expect(Object.fromEntries(strays)).toEqual({});
            // Every cell holds a drawing.
            for (let cell = 0; cell < cells[kind]; cell++) {
                let opaque = 0;
                for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (cellPixel(image, cell, size, x, y)) opaque++;
                expect(opaque, `${kind} cell ${cell}`).toBeGreaterThan(0);
            }
        },
    );

    it('names the four CDN keys the order lists', () => {
        expect(GUILD_EMBLEM_STRIPS).toEqual({
            shapes: { 24: 'ui/guild-emblem-shapes-24.png', 64: 'ui/guild-emblem-shapes-64.png' },
            symbols: { 24: 'ui/guild-emblem-symbols-24.png', 64: 'ui/guild-emblem-symbols-64.png' },
        });
        expect(GUILD_EMBLEM_KEYS).toEqual({ light: '#c0c0c0', base: '#808080', shade: '#505050' });
        expect([GUILD_EMBLEM_OUTLINE, GUILD_EMBLEM_RIM]).toEqual(['#141b2d', '#f4efdd']);
    });
});

describe('the symbol on its frame (owner 2026-12-21)', () => {
    it('has one offset row for every frame, and none for anything else', () => {
        expect(Object.keys(GUILD_EMBLEM_SYMBOL_OFFSETS).sort()).toEqual([...GUILD_EMBLEM_SHAPES].sort());
        expect(GUILD_EMBLEM_SYMBOL_OFFSETS).toEqual({
            shield: { 64: -1, 24: 0 },
            circle: { 64: 0, 24: 0 },
            diamond: { 64: 0, 24: 0 },
            hexagon: { 64: 0, 24: 0 },
            star: { 64: 3, 24: 1 },
            pennant: { 64: -4, 24: -1 },
            crest: { 64: 0, 24: 0 },
            lantern: { 64: 1, 24: 0 },
        });
    });

    it('scales the 64 px row to the vector stand-in box', () => {
        for (const shape of GUILD_EMBLEM_SHAPES) {
            expect(guildEmblemSymbolOffset(shape, 'vector')).toBe((GUILD_EMBLEM_SYMBOL_OFFSETS[shape][64] * GUILD_EMBLEM_BOX) / 64);
            for (const size of GUILD_EMBLEM_ART_SIZES) expect(guildEmblemSymbolOffset(shape, size)).toBe(GUILD_EMBLEM_SYMBOL_OFFSETS[shape][size]);
        }
    });

    /** Every opaque symbol pixel (outline and rim included) that does not land on the frame's body keys. */
    function overhang(size: GuildEmblemArtSize, shapeCell: number, symbolCell: number, offset: number): number {
        const shapes = strip('shapes', size);
        const symbols = strip('symbols', size);
        let outside = 0;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (!cellPixel(symbols, symbolCell, size, x, y)) continue;
                const under = cellPixel(shapes, shapeCell, size, x, y + offset);
                if (!under || !BODY.has(under)) outside++;
            }
        }
        return outside;
    }

    it.each(GUILD_EMBLEM_ART_SIZES)('puts every symbol pixel on its frame body in all 96 pairs at %i px', size => {
        const misses: string[] = [];
        GUILD_EMBLEM_SHAPES.forEach((shape, shapeCell) => {
            GUILD_EMBLEM_SYMBOLS.forEach((symbol, symbolCell) => {
                const outside = overhang(size, shapeCell, symbolCell, guildEmblemSymbolOffset(shape, size));
                if (outside > 0) misses.push(`${symbol} on ${shape}: ${outside} px`);
            });
        });
        expect(GUILD_EMBLEM_SHAPES.length * GUILD_EMBLEM_SYMBOLS.length).toBe(96);
        expect(misses).toEqual([]);
    });

    it('is what makes it fit: centered on the square, the wing overhangs the star at 64 px', () => {
        const star = GUILD_EMBLEM_SHAPES.indexOf('star');
        expect(overhang(64, star, GUILD_EMBLEM_SYMBOLS.indexOf('wing'), 0)).toBeGreaterThan(0);
        expect(overhang(64, star, GUILD_EMBLEM_SYMBOLS.indexOf('wing'), guildEmblemSymbolOffset('star', 64))).toBe(0);
    });
});

describe('the color pair and its contrast check', () => {
    it.each(BRAND.game.backdrops)('holds the rim at 3:1 or more on the panel %s', backdrop => {
        expect(contrastRatio(GUILD_EMBLEM_RIM, backdrop)).toBeGreaterThanOrEqual(3);
    });

    it.each([...GUILD_EMBLEM_COLORS])('gives %s an edge of 3:1 or more, the outline or the rim', color => {
        const fill = GUILD_EMBLEM_COLOR_FILLS[color];
        expect(Math.max(contrastRatio(fill, GUILD_EMBLEM_OUTLINE), contrastRatio(fill, GUILD_EMBLEM_RIM))).toBeGreaterThanOrEqual(3);
    });

    it('passes exactly these 16 pairs at 3:1 (a swatch edit that moves the list updates it on purpose)', () => {
        const passing: string[] = [];
        GUILD_EMBLEM_COLORS.forEach((a, i) => {
            for (const b of GUILD_EMBLEM_COLORS.slice(i + 1)) {
                if (contrastRatio(GUILD_EMBLEM_COLOR_FILLS[a], GUILD_EMBLEM_COLOR_FILLS[b]) >= GUILD_EMBLEM_PAIR_MIN_CONTRAST) passing.push(`${a}/${b}`);
            }
        });
        expect(passing).toEqual([
            'gold/crimson', 'gold/violet', 'gold/navy', 'gold/slate',
            'amber/crimson', 'amber/navy',
            'ember/navy', 'ember/ivory',
            'crimson/ivory',
            'rose/navy',
            'violet/ivory',
            'navy/sky', 'navy/teal', 'navy/meadow', 'navy/ivory',
            'slate/ivory',
        ]);
    });

    it("says a pair is low under 3:1, either way round, and the Lampkeepers' pair is not", () => {
        expect(guildEmblemPairIsLow({ primary: 'navy', secondary: 'gold' })).toBe(false);
        expect(guildEmblemPairIsLow({ primary: 'gold', secondary: 'navy' })).toBe(false);
        expect(guildEmblemPairIsLow({ primary: 'gold', secondary: 'amber' })).toBe(true);
        expect(guildEmblemPairIsLow({ primary: 'teal', secondary: 'teal' })).toBe(true);
    });
});

describe('the ramp', () => {
    it('keeps the swatch as the base, 40% toward white for light and 35% toward the outline for shade', () => {
        expect(guildEmblemRamp('navy')).toEqual({ base: [0x1f, 0x3a, 0x68], light: [0x79, 0x89, 0xa4], shade: [0x1b, 0x2f, 0x53] });
        const all = (Object.keys(GUILD_EMBLEM_COLOR_FILLS) as GuildEmblemColor[]).map(guildEmblemRamp);
        for (const ramp of all) for (const step of [ramp.light, ramp.base, ramp.shade]) for (const c of step) expect(Number.isInteger(c)).toBe(true);
    });

    it('draws 24 px art below a 48 CSS px box and 64 px art from 48 up', () => {
        expect([0, 26, 32, 47.9].map(guildEmblemArtSize)).toEqual([24, 24, 24, 24]);
        expect([48, 64, 72].map(guildEmblemArtSize)).toEqual([64, 64, 64]);
    });
});
