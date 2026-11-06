import { describe, expect, it } from 'vitest';
import {
    BYLINE_Y,
    FOOTER_Y,
    GRAPHICS_HINT_Y,
    PROMPT_Y,
    TITLE_LINE_GAP,
    TITLE_SCREEN_HEIGHT,
    TITLE_TEXT_PX,
    WORDMARK_BASELINE_Y,
    titleLineYs,
} from './title-layout';
import type { TitleLineHeights } from './title-layout';

/**
 * The title screen's four lines, once the readable floor has grown them
 * (owner 2026-10-22: "by brotherbill and friends" too small on a phone).
 *
 * A Phaser Text is `lines × (font size + stroke)` tall in its own 16px grid,
 * times its raster scale (size / 16), so the heights below are what each
 * line's `displayHeight` reads at a given drawn size.
 */
const STROKE = { byline: 6, prompt: 6, hint: 4, footer: 4 } as const;

function heightsAt(sizes: Record<keyof TitleLineHeights, number>, lines: Partial<TitleLineHeights> = {}): TitleLineHeights {
    const h = (key: keyof TitleLineHeights) => (lines[key] ?? 1) * ((16 + STROKE[key]) * sizes[key]) / 16;
    return { byline: h('byline'), prompt: h('prompt'), hint: h('hint'), footer: h('footer') };
}

interface Box {
    top: number;
    bottom: number;
}

function boxes(heights: TitleLineHeights): Record<keyof TitleLineHeights, Box> {
    const at = titleLineYs(heights);
    const box = (key: keyof TitleLineHeights): Box => ({ top: at[key] - heights[key] / 2, bottom: at[key] + heights[key] / 2 });
    return { byline: box('byline'), prompt: box('prompt'), hint: box('hint'), footer: box('footer') };
}

function expectStacked(b: Record<keyof TitleLineHeights, Box>, hintShown = true): void {
    expect(b.byline.top, 'the byline runs into the wordmark').toBeGreaterThanOrEqual(WORDMARK_BASELINE_Y);
    expect(b.prompt.top, 'the prompt runs into the byline').toBeGreaterThanOrEqual(b.byline.bottom);
    if (hintShown) {
        expect(b.hint.top, 'the hint runs into the prompt').toBeGreaterThanOrEqual(b.prompt.bottom);
        expect(b.footer.top, 'the footer runs into the hint').toBeGreaterThanOrEqual(b.hint.bottom);
    } else {
        expect(b.footer.top, 'the footer runs into the prompt').toBeGreaterThanOrEqual(b.prompt.bottom);
    }
    expect(b.footer.bottom, 'the footer runs off the screen').toBeLessThanOrEqual(TITLE_SCREEN_HEIGHT);
}

describe('titleLineYs — the title screen laid out from its edges', () => {
    it('puts every line exactly where it was authored at the authored sizes (any desktop)', () => {
        expect(titleLineYs(heightsAt(TITLE_TEXT_PX))).toEqual({
            byline: BYLINE_Y,
            prompt: PROMPT_Y,
            hint: GRAPHICS_HINT_Y,
            footer: FOOTER_Y,
            hintShown: true,
        });
    });

    it('stacks the lines without overlap on a landscape phone, every line at the floor', () => {
        // 844 CSS px across a 2338-wide game: 14 CSS px is ~39 game px, which
        // the DPR-3 raster grid lands at 44.3 (16 CSS px).
        const floor = 44.3;
        const sizes = {
            byline: Math.max(TITLE_TEXT_PX.byline, floor),
            prompt: Math.max(TITLE_TEXT_PX.prompt, floor),
            hint: Math.max(TITLE_TEXT_PX.hint, floor),
            footer: Math.max(TITLE_TEXT_PX.footer, floor),
        };
        expectStacked(boxes(heightsAt(sizes)));
        expect(titleLineYs(heightsAt(sizes)).hintShown).toBe(true);
    });

    it('lets the graphics hint give way on a portrait phone, where the four lines cannot all fit', () => {
        // 390 CSS px across 2338: the floor is ~84 game px, 96 on the raster
        // grid, and the hint and the legal line wrap to two lines each.
        const floor = 96;
        const sizes = { byline: floor, prompt: floor, hint: floor, footer: floor };
        const heights = heightsAt(sizes, { hint: 2, footer: 2 });
        const at = titleLineYs(heights);
        expect(at.hintShown).toBe(false);
        expectStacked(boxes(heights), false);
    });

    it('keeps the hint whenever the stack fits with it', () => {
        // A portrait phone where the legal line still fits on one line.
        const heights = heightsAt({ byline: 80, prompt: 80, hint: 80, footer: 80 }, { hint: 2 });
        expect(titleLineYs(heights).hintShown).toBe(true);
        expectStacked(boxes(heights));
        expect(titleLineYs(heights).prompt).toBeLessThan(PROMPT_Y);
    });

    it('places no hint where there is none, keeping the prompt where it was authored on a desktop', () => {
        const at = titleLineYs({ ...heightsAt(TITLE_TEXT_PX), hint: 0 }, false);
        expect(at).toMatchObject({ byline: BYLINE_Y, prompt: PROMPT_Y, footer: FOOTER_Y, hintShown: false });
        // On a portrait phone the prompt sits as it does when the hint gives way.
        const phone = heightsAt({ byline: 80, prompt: 80, hint: 80, footer: 80 }, { hint: 2 });
        const alone = titleLineYs({ ...phone, hint: 0 }, false);
        expect(alone.hintShown).toBe(false);
        expect(alone.prompt).toBeGreaterThan(titleLineYs(phone).prompt);
        expect(alone.footer - phone.footer / 2).toBeGreaterThanOrEqual(alone.prompt + phone.prompt / 2 + TITLE_LINE_GAP - 1e-9);
    });

    it('keeps the gap between grown lines', () => {
        const big = heightsAt({ byline: 60, prompt: 60, hint: 60, footer: 60 });
        const b = boxes(big);
        expect(b.hint.top - b.prompt.bottom).toBeGreaterThanOrEqual(TITLE_LINE_GAP - 1e-9);
        expect(b.footer.top - b.hint.bottom).toBeGreaterThanOrEqual(TITLE_LINE_GAP - 1e-9);
        expect(TITLE_SCREEN_HEIGHT - b.footer.bottom).toBeGreaterThanOrEqual(TITLE_LINE_GAP - 1e-9);
    });
});
