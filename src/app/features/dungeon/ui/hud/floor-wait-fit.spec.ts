import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { fitFloorWait } from './floor-wait-fit';

describe('fitFloorWait', () => {
    const box: NoticeRect = { left: 100, top: 50, right: 900, bottom: 450 };
    /** A panel of 400x200 at its usual text, as wide and as tall as its text. */
    const sizeAt = (text: number) => ({ width: 400 * text, height: 200 * text });
    const fit = (stays: NoticeRect[], first: NoticeRect[] = [], second: NoticeRect[] = []) =>
        fitFloorWait({ box, sizeAt, minText: 0.6, stays, folds: [first, second] });

    it('stands in the middle of the picture, at full size, with nothing in the way', () => {
        expect(fit([{ left: 100, top: 50, right: 900, bottom: 80 }])).toEqual({ text: 1, left: 200, top: 100, fold: 0 });
    });

    it('moves off the middle before its text gets smaller', () => {
        const bar = { left: 100, top: 300, right: 900, bottom: 450 };
        expect(fit([bar])).toEqual({ text: 1, left: 200, top: 44, fold: 0 });
    });

    it('makes its text smaller before anything folds', () => {
        const bar = { left: 100, top: 250, right: 900, bottom: 450 };
        const found = fit([bar], [{ left: 100, top: 50, right: 200, bottom: 250 }]);
        expect(found.text).toBeCloseTo(0.9);
        expect(found.fold).toBe(0);
    });

    it('folds the pieces that may only when it would be much smaller beside them, and is full size again then', () => {
        const map = { left: 300, top: 50, right: 700, bottom: 450 };
        expect(fit([], [map])).toEqual({ text: 1, left: 200, top: 100, fold: 1 });
    });

    it('goes down to the smallest text once they are folded', () => {
        const bar = { left: 100, top: 184, right: 900, bottom: 450 };
        const found = fit([bar], [{ left: 100, top: 50, right: 200, bottom: 150 }]);
        expect(found.text).toBeCloseTo(0.6);
        expect(found.fold).toBe(1);
    });

    it('has HP and the resting log give way last, with the smallest text not clear of them', () => {
        const hp = { left: 100, top: 200, right: 900, bottom: 300 };
        const map = { left: 700, top: 50, right: 900, bottom: 150 };
        const wide = { left: 100, top: 50, right: 900, bottom: 450 };
        expect(fit([], [map], [hp])).toMatchObject({ fold: 1 });
        expect(fit([], [map], [wide])).toEqual({ text: 1, left: 200, top: 100, fold: 2 });
    });

    it('is the smallest, over the least, with no room at all', () => {
        expect(fit([box])).toMatchObject({ text: 0.6, fold: 2 });
    });

    it('never makes text bigger to reach the floor', () => {
        expect(fitFloorWait({ box, sizeAt, minText: 1.4, stays: [], folds: [[], []] }).text).toBe(1);
    });

    it('is not kept off what is outside the picture', () => {
        const deck = { left: 0, top: 450, right: 1000, bottom: 900 };
        expect(fit([deck])).toEqual({ text: 1, left: 200, top: 100, fold: 0 });
    });
});
