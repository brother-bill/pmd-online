import { gameWidthForViewport, GAME_HEIGHT } from '../../../core/components/phaser-game/game-aspect';
import { TITLE_FILM_FRAME, filmRect, rectInside } from './film-fit';

/** The game's box for a desktop or touch window, in game px (1080 tall). */
function gameBox(width: number, height: number, touch = false): { width: number; height: number } {
    return { width: gameWidthForViewport(width, height, touch), height: GAME_HEIGHT };
}

describe('filmRect: the front door films, contained in the game box', () => {
    it('fills a 16:9 box exactly', () => {
        expect(filmRect(1920, 1080)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
        expect(filmRect(1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    });

    it('never stretches: the picture is 16:9 in every box', () => {
        for (const [w, h] of [
            [2520, 1080],
            [2640, 1080],
            [1920, 1200],
            [1440, 1080],
            [390, 180],
            [390, 844],
        ]) {
            const rect = filmRect(w, h);
            expect(rect.width / rect.height).toBeCloseTo(16 / 9, 9);
            expect(rectInside(rect, { x: 0, y: 0, width: w, height: h }, 1e-9)).toBe(true);
            // Centered: the bars either side, or above and below, are equal.
            expect(rect.x).toBeCloseTo(w - rect.x - rect.width, 9);
            expect(rect.y).toBeCloseTo(h - rect.y - rect.height, 9);
        }
    });

    // The windows the ticket names, through the game's own box rule: a
    // window taller than 16:9 keeps the 16:9 game (bands outside the canvas),
    // a wider one widens it, and a touch phone's game is long over short.
    it.each([
        ['16:9', 1920, 1080, false, 0],
        ['16:10', 1680, 1050, false, 0],
        ['4:3', 1600, 1200, false, 0],
        ['21:9', 2520, 1080, false, (2520 - 1920) / 2],
        ['a portrait phone', 390, 844, true, null],
    ] as const)('at %s keeps all 1080 rows of the film, and bars only the sides', (_name, w, h, touch, bar) => {
        const box = gameBox(w, h, touch);
        const rect = filmRect(box.width, box.height);
        // Contain, not cover: nothing above or below is cut.
        expect(rect.y).toBe(0);
        expect(rect.height).toBe(GAME_HEIGHT);
        expect(rect.width).toBe(TITLE_FILM_FRAME.width);
        if (bar !== null) expect(rect.x).toBeCloseTo(bar, 9);
        else expect(rect.x).toBeGreaterThan(0);
    });

    it('scales to the tighter side of a box taller than 16:9', () => {
        expect(filmRect(1600, 1200)).toEqual({ x: 0, y: 150, width: 1600, height: 900 });
    });

    it('agrees between the intro layer (CSS px) and the title camera (game px) at every scale', () => {
        // The intro measures the canvas box in CSS px, the title in game px:
        // the same box at a different scale must give the same picture at
        // that scale, or the handover jumps.
        const game = filmRect(2520, 1080);
        const css = filmRect(2520 / 1.5, 1080 / 1.5);
        for (const key of ['x', 'y', 'width', 'height'] as const) {
            expect(css[key] * 1.5).toBeCloseTo(game[key], 9);
        }
    });

    it('gives an empty rectangle, not NaN, for a box that is not laid out', () => {
        expect(filmRect(0, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
        expect(filmRect(800, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
        expect(filmRect(Number.NaN, 600)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    });
});

describe('rectInside', () => {
    const picture = { x: 300, y: 0, width: 1920, height: 1080 };

    it('holds a rectangle wholly inside', () => {
        expect(rectInside({ x: 2000, y: 980, width: 180, height: 60 }, picture)).toBe(true);
    });

    it('refuses one straddling the picture edge into a bar', () => {
        expect(rectInside({ x: 2150, y: 980, width: 180, height: 60 }, picture)).toBe(false);
        expect(rectInside({ x: 280, y: 980, width: 180, height: 60 }, picture)).toBe(false);
    });

    it('allows the given slack on each edge, and no more', () => {
        expect(rectInside({ x: 299.5, y: 0, width: 100, height: 100 }, picture, 1)).toBe(true);
        expect(rectInside({ x: 298, y: 0, width: 100, height: 100 }, picture, 1)).toBe(false);
    });
});
