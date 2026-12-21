import { describe, expect, it } from 'vitest';
import { SCROLL_KEYS, scrollEnds, scrollListBy, scrollStepTarget, type RowSpan } from './scroll-step';

/** Five 30px rows, 10px apart: 0-30, 40-70, 80-110, 120-150, 160-190. */
const ROWS: RowSpan[] = [0, 1, 2, 3, 4].map(i => ({ top: i * 40, bottom: i * 40 + 30 }));
/** A box 100px tall over 190px of rows. */
const box = (scrollTop: number) => ({ scrollTop, clientHeight: 100, scrollHeight: 190 });

describe('scroll-step (doc 86 §2.5, §2.6)', () => {
    it('says whether there is more above and below', () => {
        expect(scrollEnds(box(0))).toEqual({ up: false, down: true });
        expect(scrollEnds(box(40))).toEqual({ up: true, down: true });
        expect(scrollEnds(box(90))).toEqual({ up: true, down: false });
        // Nothing to scroll: no more either way.
        expect(scrollEnds({ scrollTop: 0, clientHeight: 200, scrollHeight: 190 })).toEqual({ up: false, down: false });
    });

    it('a row down brings the next cut-off row wholly into view, and stops at the end', () => {
        // View 0-100: row 3 (80-110) is cut off, so its bottom meets the box's.
        expect(scrollStepTarget(box(0), ROWS, 'row-down')).toBe(10);
        // View 10-110: row 4 (120-150) next, clamped at the end (90).
        expect(scrollStepTarget(box(10), ROWS, 'row-down')).toBe(50);
        expect(scrollStepTarget(box(50), ROWS, 'row-down')).toBe(90);
        expect(scrollStepTarget(box(90), ROWS, 'row-down'), 'at the end: unanswered').toBeNull();
    });

    it('a row up brings the previous cut-off row in at the top, and stops at the start', () => {
        expect(scrollStepTarget(box(90), ROWS, 'row-up')).toBe(80);
        expect(scrollStepTarget(box(80), ROWS, 'row-up')).toBe(40);
        expect(scrollStepTarget(box(5), ROWS, 'row-up')).toBe(0);
        expect(scrollStepTarget(box(0), ROWS, 'row-up'), 'at the start: unanswered').toBeNull();
    });

    it('a page moves a box’s height, Home and End go to the ends', () => {
        expect(scrollStepTarget(box(0), ROWS, 'page-down')).toBe(90);
        expect(scrollStepTarget(box(90), ROWS, 'page-up')).toBe(0);
        expect(scrollStepTarget(box(40), ROWS, 'top')).toBe(0);
        expect(scrollStepTarget(box(40), ROWS, 'bottom')).toBe(90);
        expect(scrollStepTarget(box(0), ROWS, 'top')).toBeNull();
        expect(scrollStepTarget(box(90), ROWS, 'bottom')).toBeNull();
    });

    it('maps the keys of doc 86 §2.2 and §2.4 to moves', () => {
        expect(SCROLL_KEYS).toEqual({
            ArrowUp: 'row-up',
            ArrowDown: 'row-down',
            PageUp: 'page-up',
            PageDown: 'page-down',
            Home: 'top',
            End: 'bottom',
        });
    });

    it('scrolls a real element by what it measures, and answers false at the end', () => {
        const el = document.createElement('div');
        Object.defineProperty(el, 'clientHeight', { value: 100 });
        Object.defineProperty(el, 'scrollHeight', { value: 190 });
        el.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
        const rows = ROWS.map(span => {
            const row = document.createElement('p');
            row.getBoundingClientRect = () => ({ top: span.top - el.scrollTop, bottom: span.bottom - el.scrollTop }) as DOMRect;
            return row;
        });
        expect(scrollListBy(el, rows, 'row-down')).toBe(true);
        expect(el.scrollTop).toBe(10);
        expect(scrollListBy(el, rows, 'bottom')).toBe(true);
        expect(el.scrollTop).toBe(90);
        expect(scrollListBy(el, rows, 'row-down')).toBe(false);
    });
});
