import { describe, expect, it } from 'vitest';
import { COMPASS_CLOCKWISE, mirrorCompass, quartersBetween, turnClockwise, type Compass } from './facing';

/**
 * The plan's four ways (owner playtest 2026-11-29). A quarter-turn steps
 * S → W → N → E, clockwise seen from above with the camera at the bottom,
 * which is how both views turn a placed piece.
 */
describe('facing on the plan', () => {
    it('turns clockwise a quarter at a time, any whole number of quarters', () => {
        expect([0, 1, 2, 3, 4].map(q => turnClockwise('S', q))).toEqual(['S', 'W', 'N', 'E', 'S']);
        expect(turnClockwise('S', -1)).toBe('E');
        expect(turnClockwise('W', -5)).toBe('S');
        expect(turnClockwise('E', 7)).toBe('N');
    });

    it('counts the clockwise quarters between two ways, inverse to the turn', () => {
        for (const from of COMPASS_CLOCKWISE) {
            for (let q = 0; q < 4; q++) expect(quartersBetween(from, turnClockwise(from, q)), `${from} + ${q}`).toBe(q);
        }
    });

    it('mirrors left and right, never front and back', () => {
        const mirrored: Record<Compass, Compass> = { S: 'S', N: 'N', E: 'W', W: 'E' };
        for (const dir of COMPASS_CLOCKWISE) expect(mirrorCompass(dir)).toBe(mirrored[dir]);
    });
});
