import { describe, expect, it } from 'vitest';
import { HUD_BAR_COVER_MAX, hudBarCover, hudBarFollowOffsetY, hudTopCover, hudTopLane } from './hud-bar-framing';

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

describe('hudTopLane', () => {
    const frame = { left: 0, right: 390 };

    it('is the middle of what an upright phone leaves between the party panel and the wrapped floor pill', () => {
        // 390x844, as measured: the panel to 59, the HP bar to y 22, the pill from x 199 at y 26
        const lane = hudTopLane(frame, { bottom: 22 }, { left: 199, top: 26 }, { right: 59 });
        expect((lane + 0.5) * 390).toBeCloseTo(129);
    });

    it('is the view\'s own middle where the pill is beside the HP bar, or leaves no lane', () => {
        expect(hudTopLane({ left: 0, right: 1280 }, { bottom: 49 }, { left: 732, top: 14 }, { right: 236 })).toBe(0);
        expect(hudTopLane(frame, { bottom: 22 }, { left: 50, top: 26 }, { right: 59 })).toBe(0);
        // Never to the right of it, and never further than a quarter
        expect(hudTopLane(frame, { bottom: 22 }, { left: 380, top: 26 }, { right: 59 })).toBe(0);
        expect(hudTopLane(frame, { bottom: 22 }, { left: 70, top: 26 }, { right: 59 })).toBe(-0.25);
    });
});
