import { describe, expect, it } from 'vitest';

import { parseYardSpot, type YardSpot } from './yard-spot';

const SPOT: YardSpot = { x: 412.5, y: 268, facing: 'up-left', heading: 135, camera: { az: 2.4, dist: 9.5 } };

describe('parseYardSpot', () => {
    it('reads a spot back as it was written, in 2D (no camera) and 3D', () => {
        expect(parseYardSpot(SPOT)).toEqual(SPOT);
        expect(parseYardSpot({ ...SPOT, camera: null })).toEqual({ ...SPOT, camera: null });
    });

    it('is no spot without a finite place', () => {
        for (const value of [undefined, null, 'yard', [], {}, { x: 1 }, { x: Number.NaN, y: 2 }, { x: 1, y: Infinity }, { x: '1', y: 2 }]) {
            expect(parseYardSpot(value)).toBeNull();
        }
    });

    it('a facing or heading it cannot read faces down; a camera it cannot read is 2D', () => {
        expect(parseYardSpot({ x: 1, y: 2, facing: 'sideways', heading: 'north' })).toEqual({ x: 1, y: 2, facing: 'down', heading: 0, camera: null });
        for (const camera of [{ az: Number.NaN, dist: 8 }, { az: '1', dist: 8 }, { az: 1, dist: 0 }, { az: 1 }, [1, 8], 'near']) {
            expect(parseYardSpot({ ...SPOT, camera })?.camera).toBeNull();
        }
    });
});
