import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_HEIGHT, gameWidthForBox } from '../../components/phaser-game/game-aspect';
import { UPRIGHT, sidewaysView, uprightDeckPx, uprightPlan, uprightRestZoom } from './upright-layout';

const PLAYER = { width: 393, height: 873 };
const SHORT = { width: 360, height: 640 };
const TILE = 24;

describe('uprightPlan', () => {
    it('is nothing off a floor and the town, before the screen is measured, and on a tablet', () => {
        expect(uprightPlan(null, PLAYER)).toBeNull();
        expect(uprightPlan('floor', null)).toBeNull();
        expect(uprightPlan('floor', { width: 0, height: 0 })).toBeNull();
        expect(uprightPlan('floor', { width: 768, height: 1024 })).toBeNull();
    });

    it('gives the picture of a floor all the room over the buttons, on a tall phone and on a short one', () => {
        for (const screen of [PLAYER, SHORT, { width: 390, height: 664 }, { width: 390, height: 760 }, { width: 375, height: 548 }, { width: 430, height: 740 }]) {
            expect(uprightPlan('floor', screen), `${screen.width}x${screen.height}`).toEqual({ place: 'floor', rowLow: true, grows: true });
        }
    });

    it('keeps the strip, with the row under it, where the buttons would leave the picture less than that', () => {
        // 360 wide: the buttons take 284, and the strip is 202.5 tall.
        expect(uprightPlan('floor', { width: 360, height: 487 })).toEqual({ place: 'floor', rowLow: true, grows: true });
        expect(uprightPlan('floor', { width: 360, height: 486 })).toEqual({ place: 'floor', rowLow: false, grows: false });
    });

    it('moves only the row in town, whose maps already fill the screen, and only on a tall phone', () => {
        expect(uprightPlan('town', { width: 393, height: UPRIGHT.tallFromPx })).toEqual({ place: 'town', rowLow: true, grows: false });
        expect(uprightPlan('town', { width: 393, height: UPRIGHT.tallFromPx - 1 })).toEqual({ place: 'town', rowLow: false, grows: false });
    });

    it('counts the buttons as the stylesheet does, and the stylesheet leaves the log no band', () => {
        const css = readFileSync(join(process.cwd(), 'src/app/shell/phaser-game/phaser-game.component.scss'), 'utf8');
        expect(css).toContain('--pmd-upright-deck: calc(122px + 3 * clamp(48px, 15vw, 72px) + env(safe-area-inset-bottom, 0px));');
        expect(css).toContain('height: calc(var(--pmd-upright-screen) - var(--pmd-upright-deck));');
        expect(css).not.toContain('--pmd-upright-log');
        expect([300, 360, 393, 500].map(uprightDeckPx)).toEqual([266, 284, 298.85, 338]);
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
