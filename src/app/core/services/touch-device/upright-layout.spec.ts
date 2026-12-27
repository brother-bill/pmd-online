import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, gameWidthForBox } from '../../components/phaser-game/game-aspect';
import { UPRIGHT, sidewaysView, uprightPlan, uprightRestZoom } from './upright-layout';

const PLAYER = { width: 393, height: 873 };
const SHORT = { width: 360, height: 640 };
const TILE = 24;

describe('uprightPlan', () => {
    it('is nothing off a floor and the town, before the screen is measured, and on a tablet', () => {
        expect(uprightPlan(null, PLAYER, false)).toBeNull();
        expect(uprightPlan('floor', null, false)).toBeNull();
        expect(uprightPlan('floor', { width: 0, height: 0 }, false)).toBeNull();
        expect(uprightPlan('floor', { width: 768, height: 1024 }, false)).toBeNull();
    });

    it('stands the row low from 720 px of small viewport, on a floor and in town, log or no log', () => {
        for (const place of ['floor', 'town'] as const) {
            for (const hidden of [false, true]) {
                expect(uprightPlan(place, { width: 393, height: UPRIGHT.tallFromPx }, hidden)?.rowLow).toBe(true);
                expect(uprightPlan(place, { width: 393, height: UPRIGHT.tallFromPx - 1 }, hidden)?.rowLow).toBe(false);
            }
        }
    });

    it('gives a tall phone the tall picture, over the log or, with the log hidden, in its place too', () => {
        expect(uprightPlan('floor', PLAYER, false)).toEqual({ place: 'floor', rowLow: true, grows: true, logFills: true });
        expect(uprightPlan('floor', PLAYER, true)).toEqual({ place: 'floor', rowLow: true, grows: true, logFills: false });
    });

    it('leaves a short phone the strip while the log is shown, and gives the picture the room of a hidden one', () => {
        expect(uprightPlan('floor', SHORT, false)).toEqual({ place: 'floor', rowLow: false, grows: false, logFills: false });
        expect(uprightPlan('floor', SHORT, true)).toEqual({ place: 'floor', rowLow: false, grows: true, logFills: false });
    });

    it('moves only the row in town, whose maps already fill the screen', () => {
        expect(uprightPlan('town', PLAYER, true)).toEqual({ place: 'town', rowLow: true, grows: false, logFills: false });
    });
});

describe('uprightRestZoom', () => {
    it('is the base zoom, untouched, for every picture as wide as 16:9 and on a screen that is not upright', () => {
        const sideways = sidewaysView(PLAYER);
        for (const width of [1920, 2160, 2400, 2640]) expect(uprightRestZoom({ width, height: GAME_HEIGHT }, () => sideways, 5, TILE)).toBe(5);
        expect(uprightRestZoom({ width: 740, height: GAME_HEIGHT }, () => null, 5, TILE)).toBe(5);
    });

    it('never shows more tiles than the phone does on its side, nor reaches further, and wastes little', () => {
        for (const screen of [PLAYER, SHORT, { width: 390, height: 844 }, { width: 412, height: 915 }, { width: 430, height: 740 }]) {
            const sideways = sidewaysView(screen);
            for (let height = Math.ceil(screen.width / 1.7); height <= screen.height - 284; height += 7) {
                const width = gameWidthForBox(screen.width, height);
                const zoom = uprightRestZoom({ width, height: GAME_HEIGHT }, () => sideways, 5, TILE);
                const across = width / (zoom * TILE);
                const down = GAME_HEIGHT / (zoom * TILE);
                expect(across * down).toBeLessThanOrEqual(sideways.tiles + 1e-6);
                expect(Math.max(across, down)).toBeLessThanOrEqual(sideways.across + 1e-6);
                expect(across * down).toBeGreaterThan(sideways.tiles * 0.95);
            }
        }
    });
});
