import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { HidingFloorRow } from '../../config/hiding-floor.config';
import { clampHidingStep, currentPeek, hidingFloorOver, hidingFloorPlays, hidingStepAfter, reachesPeek } from './hiding-floor';

/**
 * A Hiding floor's rules (doc 71 §15 item 7): which peek is current after
 * `step` peeks reached, whether a walker has reached it, one peek at a
 * time, and when the floor plays at all.
 */

const ROW: HidingFloorRow = {
    peeks: [
        { x: 5, y: 9 },
        { x: 15, y: 6 },
        { x: 10, y: 4 },
    ],
};

describe('hiding-floor', () => {
    describe('currentPeek and hidingFloorOver', () => {
        it('shows the first peek on arrival and each next one as a peek is reached', () => {
            expect(currentPeek(ROW, 0)).toEqual({ x: 5, y: 9 });
            expect(currentPeek(ROW, 1)).toEqual({ x: 15, y: 6 });
            expect(currentPeek(ROW, 2)).toEqual({ x: 10, y: 4 });
            expect(hidingFloorOver(ROW, 2)).toBe(false);
        });

        it('has no peek left once all three are reached: the boss is out', () => {
            expect(currentPeek(ROW, 3)).toBeNull();
            expect(hidingFloorOver(ROW, 3)).toBe(true);
        });

        it('holds a step from the wire to the row', () => {
            expect(clampHidingStep(ROW, -2)).toBe(0);
            expect(clampHidingStep(ROW, 9)).toBe(3);
            expect(clampHidingStep(ROW, 1.7)).toBe(1);
            expect(clampHidingStep(ROW, Number.NaN)).toBe(0);
        });
    });

    describe('reachesPeek', () => {
        it(`counts the bush's tile and every tile within ${BALANCE.hidingFloor.peekReachTiles}, diagonals included`, () => {
            const peek = { x: 5, y: 9 };
            expect(reachesPeek({ x: 5, y: 9 }, peek)).toBe(true);
            expect(reachesPeek({ x: 6, y: 10 }, peek)).toBe(true);
            expect(reachesPeek({ x: 4, y: 9 }, peek)).toBe(true);
            expect(reachesPeek({ x: 7, y: 9 }, peek)).toBe(false);
            expect(reachesPeek({ x: 5, y: 11 }, peek)).toBe(false);
        });

        it('reads the reach from BALANCE unless told otherwise', () => {
            expect(BALANCE.hidingFloor.peekReachTiles).toBeGreaterThanOrEqual(1);
            expect(reachesPeek({ x: 7, y: 9 }, { x: 5, y: 9 }, 2)).toBe(true);
        });
    });

    describe('hidingStepAfter, the authority’s count', () => {
        it('moves on when ANY walker reaches the current peek', () => {
            const far = { x: 10, y: 12 };
            expect(hidingStepAfter(ROW, 0, [far])).toBe(0);
            expect(hidingStepAfter(ROW, 0, [far, { x: 5, y: 10 }])).toBe(1);
        });

        it('takes one peek at a time: standing at a later peek skips nothing', () => {
            expect(hidingStepAfter(ROW, 0, [{ x: 15, y: 6 }, { x: 10, y: 4 }])).toBe(0);
            expect(hidingStepAfter(ROW, 1, [{ x: 10, y: 4 }])).toBe(1);
            expect(hidingStepAfter(ROW, 2, [{ x: 10, y: 5 }])).toBe(3);
        });

        it('stays put once every peek is reached, and with nobody on the board', () => {
            expect(hidingStepAfter(ROW, 3, [{ x: 10, y: 4 }])).toBe(3);
            expect(hidingStepAfter(ROW, 1, [])).toBe(1);
        });
    });

    describe('hidingFloorPlays', () => {
        const base = { row: ROW, sceneBeat: 'act4.ogerpon', rowBeat: 'act4.ogerpon', partySpeaks: true };

        it('plays for the Keeper row’s own beat, in a party whose every build speaks it', () => {
            expect(hidingFloorPlays(base)).toBe(true);
        });

        it('keeps the ordinary floor for another scene, no scene, no row or an older build in the party', () => {
            expect(hidingFloorPlays({ ...base, sceneBeat: null })).toBe(false);
            expect(hidingFloorPlays({ ...base, sceneBeat: 'act4.terapagos' })).toBe(false);
            expect(hidingFloorPlays({ ...base, row: null })).toBe(false);
            expect(hidingFloorPlays({ ...base, row: { peeks: [] } })).toBe(false);
            expect(hidingFloorPlays({ ...base, rowBeat: null, sceneBeat: null })).toBe(false);
            expect(hidingFloorPlays({ ...base, partySpeaks: false })).toBe(false);
        });
    });
});
