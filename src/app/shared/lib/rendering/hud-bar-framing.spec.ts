import { describe, expect, it } from 'vitest';
import { HUD_BAR_COVER_MAX, HUD_LOG_COVER_MAX, hudBarCover, hudBarFollowOffsetY, hudLogFrameCover, hudTopCover, hudTopLane } from './hud-bar-framing';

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

describe('hudLogFrameCover: the leader clear of the log on the picture (owner 2026-12-27)', () => {
    // A 360 px tall picture of 30 px tiles, the bar 10% of it.
    const middle = (log: number) => 360 * (1 - hudLogFrameCover(0.1, log, 360, 30)) / 2;

    it('moves nothing while there is no log, or it is far enough down', () => {
        expect(hudLogFrameCover(0.1, 0, 360, 30)).toBe(0.1);
        expect(hudLogFrameCover(0.1, 0.25, 360, 30)).toBe(0.1);
    });

    it('stands the leader just high enough that the log reaches no tile beside it', () => {
        for (const log of [0.42, 0.45, 0.5, 0.55]) {
            const top = 360 * (1 - log);
            expect(top - middle(log), `${log}`).toBeCloseTo(1.7 * 30);
        }
        expect(middle(0.42)).toBeLessThan(middle(0));
    });

    it('never drives the leader off the top, and lifts past the bar\'s own cap', () => {
        expect(hudLogFrameCover(0.1, 0.95, 360, 30)).toBe(HUD_LOG_COVER_MAX);
        expect(hudBarFollowOffsetY(0.6, 1000, 1, HUD_LOG_COVER_MAX)).toBe(-300);
        expect(hudBarCover(300, { top: 0, bottom: 1000 }, 1)).toBeCloseTo(0.7);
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
