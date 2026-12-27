import { describe, expect, it } from 'vitest';
import { LEVEL_UP_PANEL_FOOT_PX, levelUpPanelFits, statPages } from './level-up-fit';

describe('levelUpPanelFits', () => {
    it('holds the panel on a computer at the normal text size, and not at the largest', () => {
        // The design box of every 16:9 window up to 1920x1080, by text size.
        expect(levelUpPanelFits({ width: 1920, height: 1080 })).toBe(true);
        expect(levelUpPanelFits({ width: 1280, height: 720 }), 'x1.5: the two-line title is cut').toBe(false);
        expect(levelUpPanelFits({ width: 960, height: 540 }), 'x2').toBe(false);
        expect(levelUpPanelFits({ width: 1920, height: LEVEL_UP_PANEL_FOOT_PX })).toBe(true);
    });

    it('keeps the panel in place while nobody has measured the box', () => {
        expect(levelUpPanelFits(null)).toBe(true);
        expect(levelUpPanelFits({ width: 0, height: 0 })).toBe(true);
    });
});

describe('statPages', () => {
    it('has no page to turn when every row is in view', () => {
        expect(statPages({ scrollHeight: 265, clientHeight: 265 }, 45)).toEqual([]);
        expect(statPages({ scrollHeight: 0, clientHeight: 0 }, 0)).toEqual([]);
    });

    it('turns whole rows and ends on the last one', () => {
        // Six rows of 45, two and a bit in view.
        expect(statPages({ scrollHeight: 270, clientHeight: 100 }, 45)).toEqual([90, 170]);
        expect(statPages({ scrollHeight: 265, clientHeight: 127 }, 45)).toEqual([90, 138]);
    });

    it('still moves on where not even one row fits', () => {
        expect(statPages({ scrollHeight: 135, clientHeight: 30 }, 45)).toEqual([45, 90, 105]);
    });
});
