import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, gameWidthForBox } from '../../components/phaser-game/game-aspect';
import { UPRIGHT, sidewaysView, uprightPlan, uprightRestZoom, type UprightOption } from './upright-layout';

const PLAYER = { width: 393, height: 873 };
const SHORT = { width: 360, height: 640 };
const OPTIONS: readonly UprightOption[] = ['a', 'b', 'c'];
const TILE = 24;

describe('uprightPlan', () => {
    it('is nothing with no option on, off a floor and the town, before it is measured, and on a tablet', () => {
        expect(uprightPlan(null, 'floor', PLAYER, false)).toBeNull();
        expect(uprightPlan('a', null, PLAYER, false)).toBeNull();
        expect(uprightPlan('a', 'floor', null, false)).toBeNull();
        expect(uprightPlan('a', 'floor', { width: 768, height: 1024 }, false)).toBeNull();
    });

    it('stands the row low from 720 px of small viewport, in every option and in town, log or no log', () => {
        for (const option of OPTIONS) {
            for (const place of ['floor', 'town'] as const) {
                for (const hidden of [false, true]) {
                    expect(uprightPlan(option, place, { width: 393, height: UPRIGHT.tallFromPx }, hidden)?.rowLow).toBe(true);
                    expect(uprightPlan(option, place, { width: 393, height: UPRIGHT.tallFromPx - 1 }, hidden)?.rowLow).toBe(false);
                }
            }
        }
    });

    it('fills the band on a tall phone: with the log, or with the panel where the picture does not take it', () => {
        for (const option of OPTIONS) expect(uprightPlan(option, 'floor', PLAYER, false)).toMatchObject({ logFills: true, panel: false });
        expect(uprightPlan('a', 'floor', PLAYER, true)).toMatchObject({ grows: true, panel: false });
        expect(uprightPlan('b', 'floor', PLAYER, true)).toMatchObject({ grows: false, panel: true });
        expect(uprightPlan('c', 'floor', PLAYER, true)).toMatchObject({ grows: true, panel: true });
    });

    it('leaves a short phone as it is while the log is shown', () => {
        for (const option of OPTIONS) {
            expect(uprightPlan(option, 'floor', SHORT, false)).toMatchObject({ rowLow: false, grows: false, panel: false, logFills: false });
        }
    });
});

describe('uprightRestZoom', () => {
    it('is the base zoom, untouched, for every picture as wide as 16:9 and with no preview on', () => {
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
