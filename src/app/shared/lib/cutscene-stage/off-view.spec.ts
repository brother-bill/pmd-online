import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { centredWorldView, offViewClearancePx, offViewPoint } from './off-view';

/**
 * The off-view mark, as plain math: the edge it reads, the clearance past
 * it, and the view a centred camera shows. The beach's sweep over screen
 * shapes is `beach-stage.spec.ts`.
 */
const { spriteWidthFloorPx: floor, marginPx: margin } = BALANCE.cutsceneOffView;

describe('offViewClearancePx', () => {
    it('is the floor plus the margin for a sprite not drawn yet, or one narrower than the floor', () => {
        expect(offViewClearancePx()).toBe(floor + margin);
        expect(offViewClearancePx([floor / 2])).toBe(floor + margin);
    });

    it('is the widest sprite\'s whole width plus the margin when that is wider', () => {
        expect(offViewClearancePx([20, floor + 30, floor + 10])).toBe(floor + 30 + margin);
    });

    it('counts a width that is not a number as nothing, and a flipped (negative) one by its size', () => {
        expect(offViewClearancePx([Number.NaN, Number.POSITIVE_INFINITY])).toBe(floor + margin);
        expect(offViewClearancePx([-(floor + 20)])).toBe(floor + 20 + margin);
    });
});

describe('offViewPoint', () => {
    const view = { x: -120, width: 880 };

    it('stands east marks past the right edge and west marks past the left, on their own row', () => {
        expect(offViewPoint(view, { side: 'east', y: 190 })).toEqual({ x: 760 + floor + margin, y: 190 });
        expect(offViewPoint(view, { side: 'west', y: 236 })).toEqual({ x: -120 - floor - margin, y: 236 });
    });

    it('stands a wide sprite further out', () => {
        const wide = floor + 40;
        expect(offViewPoint(view, { side: 'east', y: 0 }, [wide]).x).toBe(760 + wide + margin);
        expect(offViewPoint(view, { side: 'west', y: 0 }, [wide]).x).toBe(-120 - wide - margin);
    });
});

describe('offViewPoint with the art (owner R1)', () => {
    /** 640 px of art under a 22:9 view 880 wide: 120 px of black a side. */
    const view = { x: -120, width: 880 };
    const art = { x: 0, width: 640 };

    it('stands a mark past the ART\'s edge when the art ends inside the view, so no black is crossed', () => {
        expect(offViewPoint(view, { side: 'east', y: 190 }, [], { art })).toEqual({ x: 640 + floor + margin, y: 190 });
        expect(offViewPoint(view, { side: 'west', y: 236 }, [], { art })).toEqual({ x: -floor - margin, y: 236 });
    });

    it('stands it past the VIEW\'s edge when the view ends first (art wider than the screen)', () => {
        const narrow = { x: 100, width: 400 };
        expect(offViewPoint(narrow, { side: 'east', y: 0 }, [], { art }).x).toBe(500 + floor + margin);
        expect(offViewPoint(narrow, { side: 'west', y: 0 }, [], { art }).x).toBe(100 - floor - margin);
    });

    it('is the same point either way when the view is the art (16:9)', () => {
        const exact = { x: 0, width: 640 };
        for (const side of ['east', 'west'] as const) {
            expect(offViewPoint(exact, { side, y: 9 }, [40], { art })).toEqual(offViewPoint(exact, { side, y: 9 }, [40]));
        }
    });

    it('still takes its tuning', () => {
        const tuning = { spriteWidthFloorPx: 10, marginPx: 1 };
        expect(offViewPoint(view, { side: 'east', y: 0 }, [], { art, tuning }).x).toBe(651);
    });
});

describe('centredWorldView', () => {
    it('is the game size over the zoom, centred on the point', () => {
        expect(centredWorldView(1920, 1080, 3, { x: 320, y: 180 })).toEqual({ x: 0, y: 0, width: 640, height: 360 });
        expect(centredWorldView(2640, 1080, 3, { x: 320, y: 180 })).toEqual({ x: -120, y: 0, width: 880, height: 360 });
    });
});
