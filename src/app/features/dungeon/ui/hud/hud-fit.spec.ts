import { describe, expect, it } from 'vitest';
import { UI_SCALE_PREF_STEPS, computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import { hudBarStep, hudBoxSnug, hudBoxTight, hudTopNarrow, type HudBox } from './hud-fit';

/**
 * Which way the dungeon HUD gives way at which text size (#7763). The layout
 * itself is measured in a browser (`e2e/tests/hud-text-size.spec.ts`).
 */
const boxOf = (width: number, height: number, pref: number): HudBox => {
    const vars = computeUiScaleVars(width, height, pref);
    return { width: parseFloat(vars['--ui-box-w']), height: parseFloat(vars['--ui-box-h']) };
};

const WINDOWS = [[1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3440, 1440]] as const;

describe('hud-fit', () => {
    it('changes nothing at the normal text size or under it, on any window', () => {
        for (const [width, height] of [...WINDOWS, [1280, 720], [1024, 768], [960, 540]] as const) {
            for (const pref of UI_SCALE_PREF_STEPS.filter(step => step <= 1)) {
                const box = boxOf(width, height, pref);
                expect(hudBoxTight(box), `${width}x${height} at ${pref}`).toBe(false);
                expect(hudBoxSnug(box), `${width}x${height} at ${pref}`).toBe(false);
                expect(hudTopNarrow(box), `${width}x${height} at ${pref}`).toBe(false);
            }
        }
    });

    it('starts the panels folded at the largest text size, on every window', () => {
        for (const [width, height] of WINDOWS) expect(hudBoxSnug(boxOf(width, height, 2)), `${width}x${height}`).toBe(true);
        expect(hudBoxSnug(boxOf(1920, 1080, 1.5))).toBe(false);
    });

    it('lays out by its own rules from the first step up on a 16:9 window', () => {
        expect(hudBoxTight(boxOf(1920, 1080, 1.25))).toBe(true);
        expect(hudBoxTight(boxOf(1366, 768, 1.25))).toBe(true);
    });

    it('stands HP over Belly where the box is narrow', () => {
        expect(hudTopNarrow(boxOf(1920, 1080, 1.25))).toBe(false);
        expect(hudTopNarrow(boxOf(1920, 1080, 1.5))).toBe(true);
        expect(hudTopNarrow(boxOf(3440, 1440, 2))).toBe(false);
    });

    it('is neither before the HUD has measured itself', () => {
        for (const box of [null, { width: 0, height: 0 }]) {
            expect(hudBoxSnug(box)).toBe(false);
            expect(hudTopNarrow(box)).toBe(false);
            expect(hudBoxTight(box)).toBe(false);
        }
        expect(hudBarStep(0)).toBe('wide');
    });

    it('gives the bar up a step at a time as its room runs out', () => {
        expect([1350, 1200, 1199, 800, 799, 670, 669, 400].map(hudBarStep)).toEqual([
            'wide', 'wide', 'paired', 'paired', 'half', 'half', 'least', 'least',
        ]);
    });
});
