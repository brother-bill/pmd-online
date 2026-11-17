import { describe, expect, it } from 'vitest';

import { hasSprite } from '../../../shared/config/sprite-coverage';
import {
    LAKESIDE_FLYER_COUNT,
    LAKESIDE_FLYER_DEX_ID,
    lakesideFlyerPose,
} from './lakeside-wildlife';

describe('lakeside background wildlife', () => {
    it('uses an approved existing sprite and caps the scene at two shared-sheet instances', () => {
        expect(LAKESIDE_FLYER_DEX_ID).toBe('0278');
        expect(hasSprite(Number(LAKESIDE_FLYER_DEX_ID))).toBe(true);
        expect(LAKESIDE_FLYER_COUNT).toBe(2);
    });

    it('makes deterministic, separated flyby paths around the lake', () => {
        const first = lakesideFlyerPose(0, 0, false);
        expect(lakesideFlyerPose(0, 0, false)).toEqual(first);
        const second = lakesideFlyerPose(1, 0, false);
        expect(second.x).toBeCloseTo(-first.x);
        expect(second.z).toBeCloseTo(2 * -25 - first.z);
        expect(first.y).toBeGreaterThan(15);
        expect(lakesideFlyerPose(0, 21_000, false)).not.toEqual(first);
    });

    it('freezes the path and hover animation clock when reduced motion is enabled', () => {
        expect(lakesideFlyerPose(0, 42_000, true)).toEqual(lakesideFlyerPose(0, 0, true));
        expect(lakesideFlyerPose(1, 18_000, true)).toEqual(lakesideFlyerPose(1, 0, true));
    });
});
