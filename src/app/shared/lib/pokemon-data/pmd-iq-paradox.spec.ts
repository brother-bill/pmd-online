import { describe, expect, it } from 'vitest';
import { pmdGenerations } from './pmd-generations';
import { iqGroupFor } from './pmd-iq';
import { PARADOX_IQ } from './pmd-iq-paradox';

/** The groups of doc 115 §4, as the owner approved them on 2027-01-01. */
const APPROVED: Readonly<Record<string, readonly string[]>> = {
    A: ['Sandy Shocks', 'Slither Wing', 'Iron Moth'],
    B: ['Scream Tail', 'Iron Bundle'],
    C: ['Iron Jugulis', 'Iron Thorns'],
    D: ['Walking Wake', 'Iron Leaves'],
    E: ['Great Tusk', 'Iron Treads', 'Iron Hands', 'Roaring Moon'],
    F: ['Brute Bonnet', 'Iron Valiant'],
    G: ['Flutter Mane'],
};

const dex = pmdGenerations.get(9).species;
const groupOf = (name: string): string => {
    const species = dex.get(name)!;
    return iqGroupFor(species.num, species.eggGroups);
};

describe('the IQ groups of the 16 Paradox Pokémon (doc 115 §4)', () => {
    it('are the approved ones', () => {
        for (const [group, names] of Object.entries(APPROVED)) {
            for (const name of names) expect(groupOf(name), name).toBe(group);
        }
        const nums = Object.values(APPROVED).flat().map(name => dex.get(name)!.num);
        expect(nums).toHaveLength(16);
        expect(Object.keys(PARADOX_IQ).map(Number)).toEqual(nums.sort((a, b) => a - b));
    });

    it('are each the group of the Pokémon it resembles', () => {
        for (const [num, { group, like }] of Object.entries(PARADOX_IQ)) {
            expect(groupOf(like), `#${num} is like ${like}`).toBe(group);
        }
    });

    it('leave the four with no place in the game on the egg-group rule', () => {
        for (const name of ['Gouging Fire', 'Raging Bolt', 'Iron Boulder', 'Iron Crown']) {
            expect(PARADOX_IQ[dex.get(name)!.num], name).toBeUndefined();
            expect(groupOf(name), name).toBe('C');
        }
    });
});
