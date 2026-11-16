import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { isAvailable, pickupStamps, regrowsOn, take } from './camp-pickups';

/**
 * Ground pickups' regrowth rules (ticket #3303, step 6): taken once, back
 * `regrowGameDays` garden days later, and never reopened by a clock that
 * moves backwards.
 */

const node = { id: 'twig-pile' };
const DAY = '2026-11-02';
const NEXT = '2026-11-03';

describe('camp pickups', () => {
    it('regrows one garden day after the take — "tomorrow"', () => {
        expect(BALANCE.campPickups.regrowGameDays).toBe(1);
    });

    it('a node never taken is available on any day', () => {
        expect(isAvailable(node, {}, DAY)).toBe(true);
        expect(regrowsOn(node, {})).toBeUndefined();
    });

    it('take stamps the day, and the node is bare until it regrows', () => {
        const stamps = take({}, node.id, DAY);
        expect(stamps).toEqual({ 'twig-pile': DAY });
        expect(isAvailable(node, stamps!, DAY)).toBe(false);
        expect(regrowsOn(node, stamps!)).toBe(NEXT);
        expect(isAvailable(node, stamps!, NEXT)).toBe(true);
        expect(isAvailable(node, stamps!, '2026-12-25')).toBe(true);
    });

    it('take refuses a node that is still regrowing, which is the once-a-day guard', () => {
        const stamps = take({}, node.id, DAY)!;
        expect(take(stamps, node.id, DAY)).toBeNull();
        expect(take(stamps, node.id, NEXT)).toEqual({ 'twig-pile': NEXT });
    });

    it('leaves other nodes’ stamps alone', () => {
        expect(take({ 'tall-grass': DAY }, node.id, DAY)).toEqual({ 'tall-grass': DAY, 'twig-pile': DAY });
    });

    it('a clock moving backwards never reopens a node', () => {
        // Taken on the 5th; the day reads the 2nd after a correction.
        const stamps = { 'twig-pile': '2026-11-05' };
        expect(isAvailable(node, stamps, DAY)).toBe(false);
        expect(take(stamps, node.id, DAY)).toBeNull();
        // Regrows on the day after the STAMP, not after the wound-back day.
        expect(isAvailable(node, stamps, '2026-11-05')).toBe(false);
        expect(isAvailable(node, stamps, '2026-11-06')).toBe(true);
    });

    it('refuses an unparseable day rather than stamping it', () => {
        expect(take({}, node.id, 'yesterday')).toBeNull();
        expect(take({}, node.id, '2026-02-31')).toBeNull();
        expect(isAvailable(node, { 'twig-pile': DAY }, 'nonsense')).toBe(false);
    });

    describe('pickupStamps (the stored record, whatever shape it is in)', () => {
        it('reads one terrain’s stamps', () => {
            const stored = { forest: { 'twig-pile': DAY }, cliff: { other: NEXT } };
            expect(pickupStamps(stored, 'forest')).toEqual({ 'twig-pile': DAY });
            expect(pickupStamps(stored, 'snow')).toEqual({});
        });

        it('reads nothing out of junk', () => {
            for (const stored of [undefined, null, 7, 'forest', [], { forest: [] }, { forest: 'x' }]) {
                expect(pickupStamps(stored, 'forest')).toEqual({});
            }
        });

        it('drops a stamp that is not a day key, so it cannot hold a node bare forever', () => {
            const stamps = pickupStamps({ forest: { 'twig-pile': 'soon', 'tall-grass': 3, 'fallen-branch': DAY } }, 'forest');
            expect(stamps).toEqual({ 'fallen-branch': DAY });
            expect(isAvailable(node, stamps, DAY)).toBe(true);
        });
    });
});
