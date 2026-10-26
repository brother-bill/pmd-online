import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import {
    INK_ALPHA_THRESHOLD,
    clearInkCache,
    emojiInkSegments,
    inkCentredTop,
    inkOriginY,
    inkRowsOf,
    textInkRows,
} from './ink-bounds';

/**
 * The glyph's visual bounds, read off its own raster (owner 2026-10-25:
 * emoji sat below the middle of every bubble). The browser half — a real
 * colour-emoji font on a real canvas — is `e2e/tests/bubble-ink-centre.spec.ts`;
 * this file pins the arithmetic and the cache with hand-made rasters.
 */

/** An RGBA raster `width` wide whose rows `inked` carry one texel at `alpha`. */
function raster(width: number, height: number, inked: readonly number[], alpha = 255): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (const y of inked) data[(y * width + Math.floor(width / 2)) * 4 + 3] = alpha;
    return data;
}

/** A Text double whose `canvas` serves `data` and counts its reads. */
function fakeLabel(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: { text?: string; resolution?: number; labelHeight?: number } = {},
) {
    const reads = { count: 0 };
    const canvas = {
        width,
        height,
        getContext: () => ({
            getImageData: () => {
                reads.count++;
                return { data };
            },
        }),
    };
    const label = {
        text: options.text ?? 'x',
        canvas,
        height: options.labelHeight ?? height / (options.resolution ?? 1),
        style: { resolution: options.resolution ?? 1, fontFamily: 'Pokemon-MD', fontSize: '16px', strokeThickness: 0 },
    };
    return { label: label as unknown as Phaser.GameObjects.Text, reads };
}

afterEach(() => {
    clearInkCache();
    vi.unstubAllGlobals();
});

describe('inkRowsOf — the first and one-past-last inked row', () => {
    it('finds the ink between transparent margins', () => {
        // An emoji raster: 19 rows of font box, ink only on rows 2..16.
        const rows = Array.from({ length: 15 }, (_, i) => i + 2);
        expect(inkRowsOf(raster(8, 19, rows), 8, 19)).toEqual({ top: 2, bottom: 17 });
    });

    it('is the whole box when the ink fills it — the game face, a plain line', () => {
        const rows = Array.from({ length: 8 }, (_, i) => i);
        expect(inkRowsOf(raster(8, 8, rows), 8, 8)).toEqual({ top: 0, bottom: 8 });
    });

    it('ignores the faint resampling fringe of a scaled colour bitmap', () => {
        const data = raster(8, 12, [3, 4, 5, 6, 7, 8]);
        // A 1/255 fringe above and below: not ink.
        data[(2 * 8 + 4) * 4 + 3] = INK_ALPHA_THRESHOLD - 1;
        data[(9 * 8 + 4) * 4 + 3] = 1;
        expect(inkRowsOf(data, 8, 12)).toEqual({ top: 3, bottom: 9 });
        // …and a quarter alpha is.
        data[(9 * 8 + 4) * 4 + 3] = INK_ALPHA_THRESHOLD;
        expect(inkRowsOf(data, 8, 12)).toEqual({ top: 3, bottom: 10 });
    });

    it('is null for a blank raster', () => {
        expect(inkRowsOf(raster(4, 4, []), 4, 4)).toBeNull();
    });
});

describe('inkCentredTop — the ink in the middle of the box', () => {
    it('centres the ink, not the font box', () => {
        // Box 0..20; a 19-row font box inked on rows 2..15 only (two spare
        // rows above, four below — an emoji's uneven margin), at scale 0.5.
        const top = inkCentredTop(0, 20, 19, 0.5, { top: 2, bottom: 15 });
        expect((top + 2 * 0.5 + top + 15 * 0.5) / 2).toBe(10);
        // The font box, centred, puts that ink half a px off the middle.
        const byFontBox = inkCentredTop(0, 20, 19, 0.5, null);
        expect((byFontBox + 2 * 0.5 + byFontBox + 15 * 0.5) / 2).toBe(9.5);
    });

    it('is the font box centred when there is no reading', () => {
        expect(inkCentredTop(-14, 10, 8, 0.5, null)).toBe(-11);
        // …and a reading that IS the font box changes nothing.
        expect(inkCentredTop(-14, 10, 8, 0.5, { top: 0, bottom: 8 })).toBe(-11);
    });
});

describe('textInkRows — a live label, cached per raster', () => {
    it('reads the label raster and reports rows in its own px', () => {
        // Resolution 3: 57 texel rows for a 19 px label, ink on texel rows 6..50.
        const rows = Array.from({ length: 45 }, (_, i) => i + 6);
        const { label } = fakeLabel(raster(6, 57, rows), 6, 57, { resolution: 3 });
        expect(textInkRows(label)).toEqual({ top: 2, bottom: 17 });
    });

    it('scans a raster once, however often a bubble lays out', () => {
        const { label, reads } = fakeLabel(raster(4, 10, [3, 4, 5]), 4, 10, { text: '😀' });
        for (let i = 0; i < 5; i++) expect(textInkRows(label)).toEqual({ top: 3, bottom: 6 });
        expect(reads.count).toBe(1);
    });

    it('reads again for a different text or resolution', () => {
        const a = fakeLabel(raster(4, 10, [3]), 4, 10, { text: '😀' });
        const b = fakeLabel(raster(4, 10, [5]), 4, 10, { text: '💤' });
        const c = fakeLabel(raster(4, 20, [10]), 4, 20, { text: '😀', resolution: 2 });
        expect(textInkRows(a.label)).toEqual({ top: 3, bottom: 4 });
        expect(textInkRows(b.label)).toEqual({ top: 5, bottom: 6 });
        expect(textInkRows(c.label)).toEqual({ top: 5, bottom: 5.5 });
    });

    it('is null without a readable raster — the caller keeps the font box', () => {
        const noCanvas = { text: 'hi', height: 8, style: {} } as unknown as Phaser.GameObjects.Text;
        expect(textInkRows(noCanvas)).toBeNull();
        const tainted = {
            text: 'hi',
            height: 8,
            style: { resolution: 1 },
            canvas: {
                width: 4,
                height: 8,
                getContext: () => ({
                    getImageData: () => {
                        throw new Error('SecurityError');
                    },
                }),
            },
        } as unknown as Phaser.GameObjects.Text;
        expect(textInkRows(tainted)).toBeNull();
    });
});

describe('inkOriginY — a box-less glyph pinned by its ink', () => {
    it("pins an emoji's inked bottom, not its font box's", () => {
        const { label } = fakeLabel(raster(4, 20, [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]), 4, 20);
        expect(inkOriginY(label, 'bottom')).toBe(16 / 20);
        expect(inkOriginY(label, 'middle')).toBe(10 / 20);
    });

    it('is the plain origin for a glyph that inks its whole box, or cannot be read', () => {
        const full = fakeLabel(raster(4, 8, [0, 1, 2, 3, 4, 5, 6, 7]), 4, 8);
        expect(inkOriginY(full.label, 'bottom')).toBe(1);
        expect(inkOriginY(full.label, 'middle')).toBe(0.5);
        const unread = { text: '!', height: 8, style: {} } as unknown as Phaser.GameObjects.Text;
        expect(inkOriginY(unread, 'bottom')).toBe(1);
    });
});

describe('emojiInkSegments — the DOM chips keep the same rule', () => {
    it('splits a line into text and emoji runs, emoji whole (modifiers, ZWJ, VS16)', () => {
        const runs = emojiInkSegments('gg 👍🏽 wp ❤️ 👩\u200D🍳!', 'Pokemon-MD');
        expect(runs.map(run => run.text)).toEqual(['gg ', '👍🏽', ' wp ', '❤️', ' ', '👩\u200D🍳', '!']);
        // jsdom has no OffscreenCanvas: nothing measurable, nothing moved.
        expect(runs.every(run => run.shiftEm === 0)).toBe(true);
    });

    it('is one unshifted run for plain text, ♪ included (the game face draws it)', () => {
        expect(emojiInkSegments('Hi ♪', 'Pokemon-MD')).toEqual([{ text: 'Hi ♪', shiftEm: 0 }]);
    });

    it("moves an emoji's ink middle onto the capitals' middle", () => {
        // A probe canvas whose ink depends on what was drawn, 64 px per em,
        // baseline at row 128: 'H' inks 32 px up from the baseline (middle
        // 16 px up), the emoji 56 px up and 8 down (middle 24 px up).
        const inkFor: Record<string, [number, number]> = { H: [96, 128], '😀': [72, 136] };
        class FakeOffscreenCanvas {
            constructor(readonly width: number, readonly height: number) {}
            private drawn = '';
            getContext() {
                return {
                    font: '',
                    textBaseline: '',
                    fillStyle: '',
                    fillText: (text: string) => void (this.drawn = text),
                    getImageData: () => {
                        const [top, bottom] = inkFor[this.drawn];
                        return { data: raster(this.width, this.height, Array.from({ length: bottom - top }, (_, i) => top + i)) };
                    },
                };
            }
        }
        vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
        const [, emoji] = emojiInkSegments('a😀', 'Pokemon-MD');
        // 8 px of 64 higher than the capitals: down an eighth of an em.
        expect(emoji).toEqual({ text: '😀', shiftEm: 0.125 });
    });
});
