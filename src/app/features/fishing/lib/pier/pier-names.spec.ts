import type { PierAngler } from './pier-anglers';
import { namedAnglers } from './pier-names';
import { PIER_PLACES } from './pier-places';

/** Whose name shows over the pier (doc 108 §4). */

const angler = (arrival: number, extra: Partial<PierAngler> = {}): PierAngler => ({
    arrival, party: false, phase: 'rest', held: null, heldUntil: 0, place: PIER_PLACES[arrival] ?? null,
    peer: { peerId: `p${arrival}`, name: `Team ${arrival}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0 },
    ...extra,
});
const crowd = (count: number, extra: Record<number, Partial<PierAngler>> = {}) => Array.from({ length: count }, (_, i) => angler(i, extra[i]));
const named = (anglers: readonly PierAngler[], ...speaking: number[]) => [...namedAnglers(anglers, new Set(speaking))].sort((a, b) => a - b);

describe('namedAnglers', () => {
    it.each([
        [1, [0]],
        [4, [0, 1, 2]],
        [13, [0, 1, 2]],
    ])('names the three nearest of %i', (count, names) => {
        expect(named(crowd(count))).toEqual(names);
    });

    it('goes by place, not by who came first', () => {
        const swapped = crowd(5, { 0: { place: PIER_PLACES[4] }, 4: { place: PIER_PLACES[0] } });
        expect(named(swapped)).toEqual([1, 2, 4]);
    });

    it('names your party wherever they stand, a place or none', () => {
        expect(named(crowd(13, { 9: { party: true }, 12: { party: true, place: null } }))).toEqual([0, 1, 2, 9, 12]);
    });

    it('names a speaker and a catcher, for as long as they speak or hold it up', () => {
        const held = { species: 'Magikarp', tier: 'common', shiny: false } as const;
        expect(named(crowd(13, { 7: { held } }), 11)).toEqual([0, 1, 2, 7, 11]);
        expect(named(crowd(13))).toEqual([0, 1, 2]);
    });

    it('does not count somebody with no place as near', () => {
        expect(named([angler(60, { place: null }), angler(0)])).toEqual([0]);
    });
});
