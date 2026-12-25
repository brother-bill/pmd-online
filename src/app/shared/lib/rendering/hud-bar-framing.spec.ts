import { describe, expect, it } from 'vitest';
import { HUD_BAR_COVER_MAX, hudBarCover, hudBarFollowOffsetY, hudTopCover } from './hud-bar-framing';

/** The camera framing offset for the bottom bar (doc 69 §12 risk 1, H10). */
describe('hud-bar-framing (doc 69 §12 risk 1, H10)', () => {
    it('lifts the leader by half the covered height, in whole world px', () => {
        // 1080 px view, bar covers 14%, zoom 2: 151.2 / 2 / 2 = 37.8 -> 38
        expect(hudBarFollowOffsetY(0.14, 1080, 2)).toBe(-38);
        expect(Number.isInteger(hudBarFollowOffsetY(0.13, 777, 3))).toBe(true);
    });

    it('is zero with no bar or a bad measure, and caps a runaway cover', () => {
        expect(hudBarFollowOffsetY(0, 1080, 2)).toBe(0);
        expect(hudBarFollowOffsetY(0.2, 0, 2)).toBe(0);
        expect(hudBarFollowOffsetY(0.2, 1080, 0)).toBe(0);
        expect(hudBarFollowOffsetY(Number.NaN, 1080, 2)).toBe(0);
        expect(hudBarFollowOffsetY(0.9, 1000, 1)).toBe(hudBarFollowOffsetY(HUD_BAR_COVER_MAX, 1000, 1));
    });

    it('measures the share of the frame under the bar top', () => {
        expect(hudBarCover(900, { top: 0, bottom: 1000 })).toBeCloseTo(0.1);
        expect(hudBarCover(1200, { top: 0, bottom: 1000 })).toBe(0);
        expect(hudBarCover(0, { top: 0, bottom: 1000 })).toBe(HUD_BAR_COVER_MAX);
        expect(hudBarCover(10, { top: 0, bottom: 0 })).toBe(0);
    });
});

describe('hudTopCover', () => {
    it('is the share the HP bar hides from the top, never more than the most a bar covers', () => {
        expect(hudTopCover(150, { top: 50, bottom: 1050 })).toBeCloseTo(0.1);
        expect(hudTopCover(20, { top: 50, bottom: 1050 })).toBe(0);
        expect(hudTopCover(900, { top: 0, bottom: 1000 })).toBe(HUD_BAR_COVER_MAX);
        expect(hudTopCover(10, { top: 0, bottom: 0 })).toBe(0);
    });
});
