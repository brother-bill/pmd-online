import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { GUILD_EMBLEM_COLORS, GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblem } from '@singularity/pmd-contracts';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { GUILD_BANNER_SYMBOLS, GUILD_BANNER_SYMBOL_PX } from '../../config/guild-banner-symbols';
import { guildEmblemSymbolOffset, rgbContrast } from '../../config/guild-emblem-art';
import { BANNER_MIN_CONTRAST, GUILD_BANNER_SIZE, GUILD_GATE_BANNER_SIZE, guildBannerCanvas, hallRamp, lineOn, paintGuildBanner, paintGuildGateBanner, type PixelArt } from './guild-banner';

/** The hall's Guild banner, on the emblem's real strip (doc 102 §4 idea 1; owner 2026-12-24: part of the hall, every one readable). */

const strip = decodePng(
    new Uint8Array(readFileSync(join(import.meta.dirname, '../../../../../testing/fixtures/guild-emblem/guild-emblem-shapes-24.png'))),
    bytes => new Uint8Array(inflateSync(bytes)),
);
const cellOf = (shape: GuildEmblem['shape']) => {
    const cell = GUILD_EMBLEM_SHAPES.indexOf(shape);
    const pixels = new Uint8ClampedArray(24 * 24 * 4);
    for (let y = 0; y < 24; y++) {
        const from = (y * strip.width + cell * 24) * 4;
        pixels.set(strip.data.subarray(from, from + 24 * 4), y * 24 * 4);
    }
    return pixels;
};
const EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' };
const paint = (emblem: Partial<GuildEmblem>) => paintGuildBanner(cellOf(emblem.shape ?? EMBLEM.shape), { ...EMBLEM, ...emblem });
const picture = (art: PixelArt) => Buffer.from(art.data).toString('base64');

describe('the Guild banner', () => {
    it('is small, casts a shadow, and is otherwise solid pixels in the painting\'s own palette or its line and wood', () => {
        const art = paint({});
        expect([art.width, art.height]).toEqual([GUILD_BANNER_SIZE.width, GUILD_BANNER_SIZE.height]);
        const alphas = new Set(Array.from({ length: art.width * art.height }, (_, i) => art.data[i * 4 + 3]));
        expect([...alphas].sort((a, b) => a - b)).toEqual([0, 120, 255]);
        // Every channel ends in 7 or f, as the hall's do: no navy outline, no ivory rim.
        for (let i = 0; i < art.data.length; i += 4) {
            if (art.data[i + 3] !== 255) continue;
            for (let c = 0; c < 3; c++) expect(art.data[i + c] & 7).toBe(7);
        }
    });

    it('has twelve symbols, each its own picture, and no two banners of 96 alike', () => {
        for (const symbol of GUILD_EMBLEM_SYMBOLS) {
            expect(GUILD_BANNER_SYMBOLS[symbol], symbol).toHaveLength(GUILD_BANNER_SYMBOL_PX);
            for (const row of GUILD_BANNER_SYMBOLS[symbol]) expect(row, symbol).toMatch(/^[.LBSDG]{11}$/);
        }
        const all = GUILD_EMBLEM_SHAPES.flatMap(shape => GUILD_EMBLEM_SYMBOLS.map(symbol => picture(paint({ shape, symbol }))));
        expect(new Set(all).size).toBe(96);
    });

    it('keeps every symbol inside every shape', () => {
        for (const shape of GUILD_EMBLEM_SHAPES) {
            const cell = cellOf(shape);
            for (const symbol of GUILD_EMBLEM_SYMBOLS) {
                GUILD_BANNER_SYMBOLS[symbol].forEach((row, y) => [...row].forEach((step, x) => {
                    if (step === '.') return;
                    const i = ((6 + y + guildEmblemSymbolOffset(shape, 24)) * 24 + 6 + x) * 4;
                    expect([0xc0, 0x80, 0x50], `${symbol} on ${shape} at ${x},${y}`).toContain(cell[i + 3] ? cell[i] : -1);
                }));
            }
        }
    });

    it('reads in all 144 pairs of colors: the symbol or its line stands off the shape', () => {
        for (const primary of GUILD_EMBLEM_COLORS) {
            for (const secondary of GUILD_EMBLEM_COLORS) {
                const [ground, body] = [hallRamp(primary).base, hallRamp(secondary).base];
                const best = Math.max(rgbContrast(body, ground), rgbContrast(lineOn(ground, body), ground));
                expect(best, `${primary} and ${secondary}`).toBeGreaterThanOrEqual(BANNER_MIN_CONTRAST);
            }
        }
    });

    it('stands outdoors as the same cloth on a post down to the ground, with no shadow of a wall', () => {
        const hall = paint({});
        const gate = paintGuildGateBanner(cellOf('shield'), EMBLEM);
        expect([gate.width, gate.height]).toEqual([GUILD_GATE_BANNER_SIZE.width, GUILD_GATE_BANNER_SIZE.height]);
        const pixel = (art: PixelArt, x: number, y: number) => [...art.data.subarray((y * art.width + x) * 4, (y * art.width + x) * 4 + 4)];
        for (let y = 0; y < GUILD_BANNER_SIZE.height; y++) {
            for (let x = 0; x < gate.width; x++) if (hall.alpha(x, y) === 255) expect(pixel(gate, x, y), `${x},${y}`).toEqual(pixel(hall, x, y));
        }
        expect(new Set(Array.from({ length: gate.width * gate.height }, (_, i) => gate.data[i * 4 + 3]))).toEqual(new Set([0, 255]));
        // The post alone meets the ground, in the middle.
        const foot = Array.from({ length: gate.width }, (_, x) => x).filter(x => gate.alpha(x, gate.height - 1));
        expect(foot).toEqual([13, 14, 15, 16, 17]);
    });

    it('is not drawn before the emblem\'s strips are in', () => {
        expect(guildBannerCanvas({ cell: () => null }, EMBLEM)).toBeNull();
    });
});
