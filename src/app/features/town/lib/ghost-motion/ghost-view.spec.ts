import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ghostInView } from './ghost-view';

describe('ghostInView', () => {
    const view = { x: 100, y: 200, width: 300, height: 180 };
    const margins = { marginPx: 40, hysteresisPx: 10 };

    it('a ghost inside the view is in view, whatever it was', () => {
        expect(ghostInView({ x: 250, y: 290 }, view, margins, false)).toBe(true);
        expect(ghostInView({ x: 250, y: 290 }, view, margins, true)).toBe(true);
    });

    it('the margin counts as in view, its outer edge included', () => {
        expect(ghostInView({ x: 60, y: 290 }, view, margins, false)).toBe(true);
        expect(ghostInView({ x: 440, y: 290 }, view, margins, false)).toBe(true);
        expect(ghostInView({ x: 250, y: 160 }, view, margins, false)).toBe(true);
        expect(ghostInView({ x: 250, y: 420 }, view, margins, false)).toBe(true);
        expect(ghostInView({ x: 60, y: 160 }, view, margins, false)).toBe(true);
    });

    it('a ghost out of view past the margin on any side stays out', () => {
        expect(ghostInView({ x: 59, y: 290 }, view, margins, false)).toBe(false);
        expect(ghostInView({ x: 441, y: 290 }, view, margins, false)).toBe(false);
        expect(ghostInView({ x: 250, y: 159 }, view, margins, false)).toBe(false);
        expect(ghostInView({ x: 250, y: 421 }, view, margins, false)).toBe(false);
    });

    it('a ghost in view keeps counting as in view through the hysteresis band', () => {
        // Past the margin, inside the band: held, so it does not flicker.
        expect(ghostInView({ x: 55, y: 290 }, view, margins, true)).toBe(true);
        expect(ghostInView({ x: 450, y: 290 }, view, margins, true)).toBe(true);
        expect(ghostInView({ x: 250, y: 150 }, view, margins, true)).toBe(true);
        expect(ghostInView({ x: 250, y: 430 }, view, margins, true)).toBe(true);
        // Past the band: culled.
        expect(ghostInView({ x: 49, y: 290 }, view, margins, true)).toBe(false);
        expect(ghostInView({ x: 451, y: 290 }, view, margins, true)).toBe(false);
    });

    it('a ghost pacing across the margin line does not flicker', () => {
        let inView = true;
        const seen: boolean[] = [];
        // Back and forth over x = 60 (the margin's edge), never past the band.
        for (const x of [62, 58, 61, 55, 59, 52, 63]) {
            inView = ghostInView({ x, y: 290 }, view, margins, inView);
            seen.push(inView);
        }
        expect(seen.every(Boolean)).toBe(true);
        // And one that is out stays out while it paces outside the margin.
        let out = false;
        for (const x of [59, 55, 52, 58]) {
            out = ghostInView({ x, y: 290 }, view, margins, out);
            expect(out).toBe(false);
        }
    });

    it('a camera that has not drawn yet (no area) culls nothing', () => {
        expect(ghostInView({ x: 5000, y: 5000 }, { x: 0, y: 0, width: 0, height: 0 }, margins, false)).toBe(true);
    });

    it('a position that is not a number is never in view', () => {
        expect(ghostInView({ x: Number.NaN, y: 290 }, view, margins, true)).toBe(false);
        expect(ghostInView({ x: 250, y: Number.POSITIVE_INFINITY }, view, margins, true)).toBe(false);
    });

    it("the shipped margins: a label's width and a band that holds an edge", () => {
        expect(BALANCE.townGhostCullMarginPx).toBeGreaterThanOrEqual(48);
        expect(BALANCE.townGhostCullHysteresisPx).toBeGreaterThan(0);
        expect(BALANCE.townGhostCullHysteresisPx).toBeLessThan(BALANCE.townGhostCullMarginPx);
    });
});
