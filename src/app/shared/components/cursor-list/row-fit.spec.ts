import { describe, expect, it } from 'vitest';
import { measureRowFit } from './row-fit';

/**
 * The window measurement, as arithmetic.
 *
 * jsdom has no layout — every box is 0 — so the only way to fence these
 * numbers in a unit suite is to hand the function the geometry directly.
 * That is not a compromise here: `measureRowFit` reads exactly four values
 * (`clientHeight`, and the first two children's `offsetHeight`/`offsetTop`),
 * and each of the cases below is a bug that shipped once.
 */
function list(clientHeight: number, rows: { height: number; top: number }[]): HTMLElement {
    return {
        clientHeight,
        children: rows.map(r => ({ offsetHeight: r.height, offsetTop: r.top })),
    } as unknown as HTMLElement;
}

/** `count` rows of `height`, spaced `height + margin` apart. */
function rows(count: number, height: number, margin = 0) {
    return Array.from({ length: count }, (_, i) => ({
        height,
        top: i * (height + margin),
    }));
}

describe('measureRowFit', () => {
    it('divides the box by the row stride', () => {
        expect(measureRowFit(list(200, rows(8, 50)))).toBe(3);
    });

    it('credits the last row its trailing margin', () => {
        // Four 46px rows with a 4px gap need 4*50 - 4 = 196px, not 200.
        // Counting the trailing margin reports three and wastes a row.
        expect(measureRowFit(list(197, rows(8, 46, 4)))).toBe(4);
    });

    it('holds one pixel back, so an exact fit is not clipped', () => {
        // The pane zoom makes every computed height fractional; a list that
        // rounds a hair taller than its container loses the bottom row to a
        // two-device-pixel clip. 200/50 is 4 on paper and 3 here.
        expect(measureRowFit(list(200, rows(8, 50, 0)))).toBe(3);
        expect(measureRowFit(list(201, rows(8, 50, 0)))).toBe(4);
    });

    it('falls back to the row height when there is only one row', () => {
        expect(measureRowFit(list(101, rows(1, 50)))).toBe(2);
    });

    it('never reports fewer than one row', () => {
        expect(measureRowFit(list(10, rows(3, 50)))).toBe(1);
    });

    it('DECLINES an unbounded container instead of guessing', () => {
        // The consumer's half of the bargain (doc 29 §3.6): a container
        // sized by its own rows makes this circular, and the failure has to
        // be "keep what you had", not "one row".
        expect(measureRowFit(list(0, rows(6, 50)))).toBeNull();
    });

    it('DECLINES a list with nothing rendered yet', () => {
        expect(measureRowFit(list(400, []))).toBeNull();
        expect(measureRowFit(list(400, rows(2, 0)))).toBeNull();
    });
});
