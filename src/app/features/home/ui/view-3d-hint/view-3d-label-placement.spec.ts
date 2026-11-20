import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { labelEmPx, signAimed, signLabelFade } from './view-3d-label-placement';

describe('signLabelFade', () => {
    const { signLabelFullCells: full, signLabelGoneCells: gone } = HOME_3D_WALK;

    it('shows a near sign whole and a far one not at all', () => {
        expect(signLabelFade(0)).toBe(1);
        expect(signLabelFade(full)).toBe(1);
        expect(signLabelFade(gone)).toBe(0);
        expect(signLabelFade(gone + 10)).toBe(0);
        expect(signLabelFade(Number.NaN)).toBe(0);
    });

    it('ramps down between, in whole steps with no float noise', () => {
        const mid = signLabelFade((full + gone) / 2);
        expect(mid).toBe(0.5);
        const values = Array.from({ length: 41 }, (_, i) => signLabelFade(full + (gone - full) * i / 40));
        for (const value of values) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(1);
            // A multiple of the step, to three places.
            expect(Math.round(value * 1000) % Math.round(HOME_3D_WALK.labelFadeStep * 1000)).toBe(0);
        }
        // Never brighter further off.
        for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
        // A walk across the ramp is a handful of distinct values, not one a frame.
        expect(new Set(values).size).toBeLessThanOrEqual(1 / HOME_3D_WALK.labelFadeStep + 1);
    });

    it('is up a little before the walk-up prompt is, so a sign is read as it is approached', () => {
        expect(full * 16).toBeGreaterThan(BALANCE.walkUpPromptRadiusPx);
    });
});

describe('signAimed', () => {
    it("is true while the prompt's words, any binding cut off, are the sign's", () => {
        expect(signAimed('[E] For sale: plot 2', 'For sale: plot 2')).toBe(true);
        expect(signAimed('[Ⓧ] For sale: plot 2', 'For sale: plot 2')).toBe(true);
        expect(signAimed('For sale: plot 2', 'For sale: plot 2')).toBe(true);
    });

    it('is false for another prompt or none', () => {
        expect(signAimed('[E] For sale: plot 3', 'For sale: plot 2')).toBe(false);
        expect(signAimed('[E] Your Door', 'For sale: plot 2')).toBe(false);
        expect(signAimed(null, 'For sale: plot 2')).toBe(false);
        expect(signAimed('', 'For sale: plot 2')).toBe(false);
    });
});

/**
 * The size rule `app-view-3d-label`'s host CSS states, in numbers, at the
 * ui-scale probe's three screens: 1920x1080, 2560x1440 (the owner's
 * monitor) and a portrait phone (390x844, the probe's iPhone). The
 * label is the HUD's 12px x --ui-magnification, never under the canvas
 * floor times the player's text size.
 */
describe('labelEmPx at the probe screens', () => {
    const at = (w: number, h: number, pref = 1, hudFloor = 12) =>
        labelEmPx(Number(computeUiScaleVars(w, h, pref)['--ui-magnification']), pref, hudFloor);

    it("is the HUD's own size on a desktop: 36px at 1080p, bigger on the owner's 1440p", () => {
        expect(at(1920, 1080)).toBeCloseTo(36);
        expect(at(2560, 1440)).toBeGreaterThan(at(1920, 1080));
        expect(at(2560, 1440)).toBeCloseTo(12 * Number(computeUiScaleVars(2560, 1440)['--ui-magnification']));
    });

    it('never drops under the canvas-label floor, on a phone held upright either', () => {
        // The phone's touch text floor, as styles.scss raises it.
        const phone = at(390, 844, 1, 12 * 0.69 / 0.5);
        expect(phone).toBeGreaterThanOrEqual(BALANCE.canvasTextMinCssPx);
        expect(phone).toBeGreaterThanOrEqual(12 * 0.69 / 0.5);
        for (const pref of [0.75, 1, 1.5, 2]) {
            for (const [w, h] of [[1920, 1080], [2560, 1440], [390, 844]] as const) {
                expect(at(w, h, pref)).toBeGreaterThanOrEqual(BALANCE.canvasTextMinCssPx * pref);
            }
        }
    });

    it("grows with the player's text size", () => {
        for (const [w, h] of [[1920, 1080], [2560, 1440], [390, 844]] as const) {
            expect(at(w, h, 1.5)).toBeGreaterThan(at(w, h, 1));
        }
    });

    it('falls back to the floors with no magnification published', () => {
        expect(labelEmPx(Number.NaN, 1)).toBe(BALANCE.canvasTextMinCssPx);
        expect(labelEmPx(0, 2)).toBe(BALANCE.canvasTextMinCssPx * 2);
    });
});
