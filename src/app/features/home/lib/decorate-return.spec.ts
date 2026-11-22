import { describe, expect, it } from 'vitest';

import { parseYardSpot, readDecorateWalkIn, type YardSpot } from './decorate-return';

/**
 * The spot the yard's Decorate was pressed on, as it rides through the
 * room's scene data and back (owner playtest 2026-11-21: "when i leave the
 * 3d editor when outside, it puts me back in my house"). The scene's half is
 * `decorate-door.scene.spec.ts`.
 */

const SPOT: YardSpot = { x: 412.5, y: 268, facing: 'up-left', heading: 135, camera: { stop: 2, dist: 9.5 } };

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
        for (const camera of [{ stop: -1, dist: 8 }, { stop: 1.5, dist: 8 }, { stop: 1, dist: 0 }, { stop: 1 }, [1, 8], 'near']) {
            expect(parseYardSpot({ ...SPOT, camera })?.camera).toBeNull();
        }
    });
});

describe('readDecorateWalkIn', () => {
    it('the yard\'s Decorate: open on the Yard, and walk back to the spot', () => {
        expect(readDecorateWalkIn({ decorate: 'yard', back: SPOT })).toEqual({ onYard: true, back: SPOT });
    });

    it('a walk in with no spot it can read still opens on the Yard, and stays in the house', () => {
        expect(readDecorateWalkIn({ decorate: 'yard' })).toEqual({ onYard: true, back: null });
        expect(readDecorateWalkIn({ decorate: 'yard', back: { x: 'door' } })).toEqual({ onYard: true, back: null });
    });

    it('every other arrival is neither: the door, a restart, no data', () => {
        for (const data of [undefined, null, {}, { from: 'room' }, { decorate: true, back: SPOT }, { decorate: 'room', back: SPOT }]) {
            expect(readDecorateWalkIn(data)).toEqual({ onYard: false, back: null });
        }
    });
});
