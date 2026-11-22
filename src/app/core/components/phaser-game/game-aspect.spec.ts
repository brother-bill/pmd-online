import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Scenes } from '../../../shared/enums/scenes';
import {
    GAME_HEIGHT,
    MAX_GAME_ASPECT,
    MIN_FILL_ASPECT,
    MIN_GAME_ASPECT,
    NARROW_PORTRAIT_QUERY,
    PORTRAIT_FILL_SCENES,
    gameWidthForBox,
    gameWidthForViewport,
} from './game-aspect';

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

/**
 * The portrait fill (#1341's review): the café on an upright phone takes the
 * screen above the deck, and the game's width follows that box.
 */
describe('gameWidthForBox', () => {
    it.each([
        { box: [390, 495], width: 850, why: 'iPhone 13 upright, the deck at its controls' },
        { box: [360, 304], width: 1278, why: 'a 360x640 phone upright' },
        { box: [430, 565], width: 822, why: 'a 430x932 phone upright' },
        { box: [820, 790], width: 1122, why: 'an iPad upright' },
        { box: [390, 844], width: 500, why: 'a 390x844 window upright, no deck: the whole window' },
        { box: [300, 900], width: 486, why: 'a box taller than 9:20 keeps 9:20' },
        { box: [2000, 400], width: 2640, why: 'wider than 22:9 is clamped like any game' },
        { box: [390, 0], width: 1920, why: 'a box not laid out yet: the design canvas' },
        { box: [0, 0], width: 1920, why: 'nothing at all: the design canvas' },
    ])('$box.0x$box.1 → $width ($why)', ({ box: [w, h], width }) => {
        expect(gameWidthForBox(w, h)).toBe(width);
    });

    it('is even and inside its clamp for any box', () => {
        for (let w = 100; w <= 3000; w += 71) {
            for (let h = 100; h <= 2000; h += 67) {
                const width = gameWidthForBox(w, h);
                expect(width % 2).toBe(0);
                expect(width).toBeGreaterThanOrEqual(Math.round(GAME_HEIGHT * MIN_FILL_ASPECT) - 2);
                expect(width).toBeLessThanOrEqual(Math.round(GAME_HEIGHT * MAX_GAME_ASPECT) + 2);
            }
        }
    });

    it('is the café and the town: every other scene keeps its wide game on an upright phone', () => {
        expect([...PORTRAIT_FILL_SCENES]).toEqual([
            Scenes.Restaurant,
            Scenes.HubWorld,
            Scenes.DistrictNorth,
            Scenes.DistrictSouth,
        ]);
    });

    it('fills a narrow upright window with the same query the stylesheet sizes the box by', () => {
        expect(NARROW_PORTRAIT_QUERY).toBe('(orientation: portrait) and (max-width: 500px)');
        const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const scss = readFileSync(join(appRoot, 'src/app/shell/phaser-game/phaser-game.component.scss'), 'utf8');
        expect(scss).toContain(`@media ${NARROW_PORTRAIT_QUERY} {`);
        // Before the touch block, which overrides it where there is a deck.
        expect(scss.indexOf(`@media ${NARROW_PORTRAIT_QUERY} {`)).toBeLessThan(
            scss.indexOf('@media (hover: none) and (pointer: coarse) and (orientation: portrait) {'),
        );
    });
});
