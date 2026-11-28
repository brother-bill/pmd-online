import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../config/camp-3d.config';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import {
    WATERED_SPARKLE_PERIOD_MS,
    WATERING,
    wateredSparkleAt,
    wateredSparkleLevel,
    wateredSparklePhaseMs,
} from './watering';

/**
 * The watered bed's sparkle is a twinkle (owner, 2026-11-27: "very bright
 * and fast. it should be more of a subtle twinkle and fade"). These pin the
 * envelope every view draws, so it cannot go back to a flash.
 */
describe('the watered sparkle\'s envelope (wateredSparkleAt)', () => {
    /** The sheet's four frames, as cut on the CDN: opaque px and the brightest px's linear luminance. */
    const SHEET = [{ px: 5, luma: 0.29 }, { px: 39, luma: 0.94 }, { px: 21, luma: 0.81 }, { px: 7, luma: 0.48 }];
    const STEP_MS = 1000 / 60;
    const looks = () => Array.from({ length: Math.ceil(WATERED_SPARKLE_PERIOD_MS / STEP_MS) }, (_, i) => wateredSparkleAt(i * STEP_MS));

    it('is a slow twinkle with a longer rest: 0.6 to 1.2 s of light, then a calm pause', () => {
        expect(WATERING.sparkleTwinkleMs).toBeGreaterThanOrEqual(600);
        expect(WATERING.sparkleTwinkleMs).toBeLessThanOrEqual(1200);
        expect(WATERING.sparklePauseMs).toBeGreaterThanOrEqual(WATERING.sparkleTwinkleMs);
        expect(WATERED_SPARKLE_PERIOD_MS).toBe(WATERING.sparkleTwinkleMs + WATERING.sparklePauseMs);
        // It fades for longer than it came.
        expect(WATERING.sparkleRiseShare).toBeGreaterThan(0.2);
        expect(WATERING.sparkleRiseShare).toBeLessThan(0.5);
    });

    it('never passes its peak opacity, which is quiet: half at most', () => {
        expect(WATERING.sparklePeakAlpha).toBeLessThanOrEqual(0.5);
        // Still there to be seen: the "is it watered" cue is not only the soil.
        expect(WATERING.sparklePeakAlpha).toBeGreaterThanOrEqual(0.3);
        const peak = Math.max(...looks().map(look => look.alpha));
        expect(peak).toBeLessThanOrEqual(WATERING.sparklePeakAlpha);
        expect(peak).toBeGreaterThan(WATERING.sparklePeakAlpha * 0.98);
    });

    it('cannot bloom in 3D: its brightest frame is drawn under both views\' bloom thresholds', () => {
        const brightest = Math.max(...SHEET.map(frame => frame.luma)) * WATERING.sparkleBrightness3d;
        for (const threshold of [CAMP_3D.post.bloom.threshold, HOME_3D.post.bloom.threshold]) {
            // The star's own color is under the threshold...
            expect(brightest).toBeLessThan(threshold);
            // ...so blended at its peak over any backdrop that does not bloom, the pixel does not either.
            for (const backdrop of [0, 0.3, 0.6, threshold - 0.001]) {
                expect(WATERING.sparklePeakAlpha * brightest + (1 - WATERING.sparklePeakAlpha) * backdrop).toBeLessThan(threshold);
            }
            // And the light it adds of its own is under half the threshold.
            expect(WATERING.sparklePeakAlpha * brightest).toBeLessThan(threshold * 0.5);
        }
        // Still a white star, not a grey one.
        expect(WATERING.sparkleBrightness3d).toBeGreaterThanOrEqual(0.8);
    });

    it('eases in and fades out with no cut: a 60 fps step never moves the opacity by more than a few hundredths', () => {
        const all = looks();
        let last = all.at(-1)!.alpha;
        for (const look of all) {
            expect(Math.abs(look.alpha - last)).toBeLessThan(0.06);
            last = look.alpha;
        }
        expect(wateredSparkleAt(0).alpha).toBe(0);
        expect(wateredSparkleLevel(WATERING.sparkleTwinkleMs * WATERING.sparkleRiseShare)).toBeCloseTo(1);
        // The level rises, then only falls, then rests.
        const levels = all.map(look => look.alpha);
        const top = levels.indexOf(Math.max(...levels));
        for (let i = 1; i <= top; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
        for (let i = top + 1; i < levels.length; i++) expect(levels[i]).toBeLessThanOrEqual(levels[i - 1]);
    });

    it('rests at nothing through the pause', () => {
        for (let ms = WATERING.sparkleTwinkleMs; ms < WATERED_SPARKLE_PERIOD_MS; ms += 50) {
            expect(wateredSparkleAt(ms)).toEqual({ frame: 0, alpha: 0 });
        }
        expect(wateredSparkleAt(WATERED_SPARKLE_PERIOD_MS * 3 + 10).alpha).toBe(wateredSparkleAt(10).alpha);
    });

    it('walks the sheet in order, and the white star only ever appears and leaves faint', () => {
        const lit = looks().filter(look => look.alpha > 0);
        const order = lit.map(look => look.frame).filter((frame, i, frames) => frame !== frames[i - 1]);
        expect(order).toEqual([0, 1, 2, 3]);
        const star = lit.filter(look => look.frame === 1);
        // It comes in under 40% of the peak and is gone again by about 60% of it: never a full-strength cut.
        expect(star[0].alpha).toBeLessThan(WATERING.sparklePeakAlpha * 0.4);
        expect(star.at(-1)!.alpha).toBeLessThan(WATERING.sparklePeakAlpha * 0.65);
        // The light a frame change adds at once (opacity x luminance x px) is a fraction of what the
        // old straight loop cut in: the whole white star at 0.85.
        const old = 0.85 * SHEET[1].luma * SHEET[1].px;
        let worst = 0;
        for (let i = 1; i < lit.length; i++) {
            const [a, b] = [lit[i - 1], lit[i]];
            if (a.frame === b.frame) continue;
            worst = Math.max(worst, Math.abs(b.alpha * SHEET[b.frame].luma * SHEET[b.frame].px - a.alpha * SHEET[a.frame].luma * SHEET[a.frame].px));
        }
        expect(worst).toBeLessThan(old * 0.25);
    });

    it('holds a shorter sheet to its last frame, and reads a bad clock as rest', () => {
        expect(wateredSparkleAt(WATERING.sparkleTwinkleMs * WATERING.sparkleRiseShare, 1).frame).toBe(0);
        expect(wateredSparkleAt(WATERING.sparkleTwinkleMs * 0.95, 2).frame).toBe(1);
        expect(wateredSparkleAt(Number.NaN)).toEqual({ frame: 0, alpha: 0 });
        expect(wateredSparkleAt(-100).alpha).toBe(wateredSparkleAt(WATERED_SPARKLE_PERIOD_MS - 100).alpha);
    });

    it('is small: well under one cell', () => {
        expect(WATERING.sparkleScale).toBeLessThanOrEqual(0.7);
        expect(WATERING.sparkleScale).toBeGreaterThanOrEqual(0.5);
    });
});

describe('wateredSparklePhaseMs', () => {
    it('spreads beds over the whole period, the same for the same id', () => {
        const ids = Array.from({ length: 40 }, (_, i) => `bed-${i}`);
        const phases = ids.map(id => wateredSparklePhaseMs(id));
        for (const phase of phases) {
            expect(phase).toBeGreaterThanOrEqual(0);
            expect(phase).toBeLessThan(WATERED_SPARKLE_PERIOD_MS);
        }
        expect(new Set(phases).size).toBeGreaterThan(30);
        expect(wateredSparklePhaseMs('bed-3')).toBe(phases[3]);
        expect(wateredSparklePhaseMs('bed-3', 0)).toBe(0);
    });
});
