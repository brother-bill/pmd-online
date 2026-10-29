import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, MAX_GAME_ASPECT, MIN_GAME_ASPECT, gameWidthForViewport } from './game-aspect';

/**
 * The game's width per viewport (#3112): a desktop window wider than 16:9
 * gets a wider game instead of grey side bars, and everything else is what
 * touch devices already had.
 */
describe('gameWidthForViewport', () => {
    it.each([
        // The owner's report: browser windows, toolbars taking height.
        { viewport: [2560, 1305], width: 2118, why: 'a maximised 1440p browser window' },
        { viewport: [1920, 947], width: 2190, why: 'a maximised 1080p browser window' },
        // Exactly 16:9 is the design canvas.
        { viewport: [2560, 1440], width: 1920, why: '1440p, fullscreen' },
        { viewport: [1920, 1080], width: 1920, why: '1080p, fullscreen' },
        // Taller than 16:9 keeps the 1080-tall, 1920-wide game: bands above and below.
        { viewport: [1280, 800], width: 1920, why: 'a 16:10 window' },
        { viewport: [800, 1200], width: 1920, why: 'a portrait desktop window' },
        { viewport: [600, 1400], width: 1920, why: 'a very tall desktop window, NOT long-over-short' },
        // Past 22:9 there is no room: the clamp, and side bars again.
        { viewport: [3440, 1440], width: 2580, why: 'ultrawide 21.5:9, just inside the clamp' },
        { viewport: [3840, 1080], width: 2640, why: '32:9 super-ultrawide, clamped' },
        { viewport: [1920, 400], width: 2640, why: 'a short wide window, clamped' },
    ])('desktop $viewport.0x$viewport.1 → $width ($why)', ({ viewport: [w, h], width }) => {
        expect(gameWidthForViewport(w, h, false)).toBe(width);
    });

    it.each([
        { viewport: [390, 844], width: 2338, why: 'iPhone 13 portrait' },
        { viewport: [844, 390], width: 2338, why: 'iPhone 13 landscape' },
        { viewport: [320, 480], width: 1920, why: 'the smallest supported, 3:2' },
        { viewport: [480, 320], width: 1920, why: 'the smallest supported, turned' },
        { viewport: [1024, 768], width: 1920, why: 'a 4:3 tablet' },
        { viewport: [360, 900], width: 2640, why: 'a 2.5:1 phone, clamped' },
    ])('touch $viewport.0x$viewport.1 → $width ($why)', ({ viewport: [w, h], width }) => {
        expect(gameWidthForViewport(w, h, true)).toBe(width);
    });

    it('is the touch maths it replaced, for every phone shape either way up', () => {
        // phaser-game.component.ts's deviceGameWidth() before #3112, verbatim.
        const before = (vw: number, vh: number) => {
            const long = Math.max(vw, vh);
            const short = Math.min(vw, vh);
            const aspect = Math.min(Math.max(long / short, 16 / 9), 22 / 9);
            return Math.round((1080 * aspect) / 2) * 2;
        };
        for (let short = 300; short <= 1400; short += 37) {
            for (let long = short; long <= short * 3; long += 41) {
                expect(gameWidthForViewport(short, long, true)).toBe(before(short, long));
                expect(gameWidthForViewport(long, short, true)).toBe(before(short, long));
            }
        }
    });

    it('is even, 1080-tall-relative and inside the clamp for any window', () => {
        for (let w = 200; w <= 4000; w += 113) {
            for (let h = 200; h <= 2200; h += 97) {
                for (const touch of [false, true]) {
                    const width = gameWidthForViewport(w, h, touch);
                    expect(width % 2).toBe(0);
                    expect(width / GAME_HEIGHT).toBeGreaterThanOrEqual(MIN_GAME_ASPECT - 1 / GAME_HEIGHT);
                    expect(width / GAME_HEIGHT).toBeLessThanOrEqual(MAX_GAME_ASPECT + 1 / GAME_HEIGHT);
                }
            }
        }
    });

    it('gives a desktop window the shape of its own canvas between the clamps', () => {
        // The container mirrors this aspect, so FIT leaves under a pixel of band.
        const [w, h] = [2560, 1305];
        const width = gameWidthForViewport(w, h, false);
        expect(Math.abs(h * (width / GAME_HEIGHT) - w)).toBeLessThan(1);
    });

    it('treats a window with no size yet as the design canvas', () => {
        expect(gameWidthForViewport(0, 0, false)).toBe(1920);
        expect(gameWidthForViewport(1280, 0, false)).toBe(1920);
        expect(gameWidthForViewport(0, 0, true)).toBe(1920);
    });
});
