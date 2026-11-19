import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../config/camp-3d.config';
import { FLOWER_SWAY } from '../config/flower-sway.config';
import { flowerSwayMotion, flowerSwaySeed } from './flower-strip-sway';
import {
    campWindGust,
    flowerHeadSway,
    flowerLean,
    flowerSwayShare,
    flowerSwaySpan,
    sproutShear,
} from './flower-sway';
import { plantMotion } from '../../../shared/lib/motion/plant-sway';

describe('a 3D flower head\'s sway (pure numbers)', () => {
    it('seeds a bed as the 2D bed is: by its instance id', () => {
        const id = 'bed-42';
        expect(flowerSwayMotion({ instanceId: id })).toEqual(plantMotion('flower', flowerSwaySeed(id)));
        expect(flowerHeadSway(flowerSwaySeed(id), 3)).toEqual(flowerHeadSway(flowerSwaySeed(id), 3));
    });

    it('draws each head its own period, swing and phase, inside the tuning', () => {
        const seed = flowerSwaySeed('bed-1');
        const heads = Array.from({ length: 12 }, (_, index) => flowerHeadSway(seed, index));
        expect(new Set(heads.map(head => head.phase)).size).toBe(12);
        for (const head of heads) {
            expect(head.periodMs).toBeGreaterThanOrEqual(FLOWER_SWAY.periodMs.min);
            expect(head.periodMs).toBeLessThanOrEqual(FLOWER_SWAY.periodMs.max);
            expect(head.degrees).toBeGreaterThanOrEqual(FLOWER_SWAY.degrees.min);
            expect(head.degrees).toBeLessThanOrEqual(FLOWER_SWAY.degrees.max);
        }
    });

    it('sways a bloom fully, a bud and a sprout less, and a seed and a wilt not at all', () => {
        expect(flowerSwayShare({ stage: 'bloom', still: false })).toBe(1);
        expect(flowerSwayShare({ stage: 'bud', still: false })).toBe(FLOWER_SWAY.budFactor);
        expect(flowerSwayShare({ stage: 'sprout', still: false })).toBe(FLOWER_SWAY.sproutFactor);
        expect(flowerSwayShare({ stage: 'seed', still: true })).toBe(0);
        expect(flowerSwayShare({ stage: 'wilted', still: true })).toBe(0);
    });

    it('leans only inside its span, reaches both ends of it, and rests exactly in a still wind', () => {
        const sway = flowerHeadSway(flowerSwaySeed('bed-1'), 0);
        for (const span of [flowerSwaySpan([-6, 6], sway.degrees, 1), flowerSwaySpan([-1, 6], sway.degrees, 1), flowerSwaySpan([-6, 0.5], sway.degrees, 0.5)]) {
            let low = Infinity;
            let high = -Infinity;
            for (let t = 0; t < 60; t += 0.01) {
                const lean = flowerLean(sway, span, t, 1);
                low = Math.min(low, lean);
                high = Math.max(high, lean);
            }
            expect(low).toBeGreaterThanOrEqual(span[0] - 1e-9);
            expect(high).toBeLessThanOrEqual(span[1] + 1e-9);
            expect(high - low).toBeGreaterThan((span[1] - span[0]) * 0.9);
        }
        expect(flowerLean(sway, [-4, 4], 12.3, 0)).toBe(0);
        expect(flowerLean(sway, [-4, 4], 12.3, 2)).toBe(flowerLean(sway, [-4, 4], 12.3, 1));
    });

    it('reads the gust the foliage shader writes', () => {
        const { base, swing, rate, x, z } = CAMP_3D.wind.gust;
        expect(campWindGust(3, 10, -4)).toBeCloseTo(base + swing * Math.sin(3 * rate + 10 * x - 4 * z), 12);
    });

    it('shears a sprout the way a head leans: a positive lean moves its top toward -X', () => {
        expect(sproutShear(0)).toBe(0);
        expect(sproutShear(45)).toBeCloseTo(-1, 12);
        expect(sproutShear(-45)).toBeCloseTo(1, 12);
    });
});
