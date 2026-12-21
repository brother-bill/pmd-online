import { describe, expect, it } from 'vitest';
import { LEGENDARY_TAGS } from './legendary';
import { iqGroupFor } from './pmd-iq';
import { IQ_GROUPS } from './pmd-iq-data.generated';
import { LEGENDARY_IQ_GROUPS } from './pmd-iq-legendary';
import { pmdGenerations } from './pmd-generations';

/**
 * The hand-picked IQ groups of the legendaries and mythicals Explorers of
 * Sky never had (owner, 2026-12-19, epic #85): before them every one was
 * group C through the `Undiscovered` egg group.
 */

interface DexRow {
    num: number;
    name: string;
    prevo?: string;
    tags: readonly string[];
    eggGroups: readonly string[];
}

const species = (): DexRow[] => [...pmdGenerations.get(9).species] as unknown as DexRow[];
const isLegendary = (row: DexRow): boolean => row.tags.some(tag => LEGENDARY_TAGS.includes(tag));

describe('LEGENDARY_IQ_GROUPS', () => {
    it('has a row for every legendary and mythical that EoS has no group for, and for nothing else', () => {
        const missing = new Set<number>();
        const legendaryNums = new Set<number>();
        for (const row of species()) {
            if (!isLegendary(row)) continue;
            legendaryNums.add(row.num);
            if (!IQ_GROUPS[row.num]) missing.add(row.num);
        }
        expect(Object.keys(LEGENDARY_IQ_GROUPS).map(Number).sort((a, b) => a - b))
            .toEqual([...missing].sort((a, b) => a - b));
        for (const num of Object.keys(LEGENDARY_IQ_GROUPS).map(Number)) {
            expect(legendaryNums.has(num), `#${num}`).toBe(true);
            expect(IQ_GROUPS[num], `#${num} already has an EoS group`).toBeUndefined();
        }
    });

    it('uses only the ordinary groups, never Dialga\'s, Darkrai\'s or Palkia\'s I and J', () => {
        for (const [num, group] of Object.entries(LEGENDARY_IQ_GROUPS)) {
            expect(group, `#${num}`).toMatch(/^[A-H]$/);
        }
    });

    it('gives a family one group, as EoS does', () => {
        const byName = new Map(species().map(row => [row.name, row]));
        for (const row of species()) {
            const group = LEGENDARY_IQ_GROUPS[row.num];
            if (!group || !row.prevo) continue;
            const prevo = byName.get(row.prevo);
            expect(prevo, row.prevo).toBeDefined();
            expect(LEGENDARY_IQ_GROUPS[prevo!.num], `${row.name} and ${row.prevo}`).toBe(group);
        }
    });

    it('spreads them over the groups instead of leaving them all in C', () => {
        const groups = Object.values(LEGENDARY_IQ_GROUPS);
        expect(new Set(groups).size).toBeGreaterThanOrEqual(7);
        const aggressors = groups.filter(group => group === 'C').length;
        expect(aggressors / groups.length).toBeLessThan(0.25);
    });
});

describe('iqGroupFor and the legendary table', () => {
    it('takes a later legendary\'s row over its Undiscovered egg group', () => {
        expect(iqGroupFor(888, ['Undiscovered'])).toBe('D'); // Zacian, Speedster
        expect(iqGroupFor(889, ['Undiscovered'])).toBe('E'); // Zamazenta, Tank
        expect(iqGroupFor(716, ['Undiscovered'])).toBe('H'); // Xerneas, Cleric
        expect(iqGroupFor(493, ['Undiscovered'])).toBe('F'); // Arceus, which EoS has no row for
        expect(iqGroupFor(644, ['Undiscovered'])).toBe('C'); // Zekrom stays an Aggressor
    });

    it('leaves the EoS legendaries on their own groups', () => {
        expect(iqGroupFor(483)).toBe('I'); // Dialga
        expect(iqGroupFor(484)).toBe('J'); // Palkia
        expect(iqGroupFor(377)).toBe('E'); // Regirock
    });

    it('leaves an Undiscovered Pokémon that is not legendary on the egg-group rule', () => {
        expect(iqGroupFor(793, ['Undiscovered'])).toBe('C'); // Nihilego, an Ultra Beast
    });
});
