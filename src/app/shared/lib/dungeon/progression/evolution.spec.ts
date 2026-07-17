import { evolutionOptionsFor } from './evolution';

describe('evolution engine (doc 12)', () => {
    it('level evolutions gate on the dex evoLevel', () => {
        expect(evolutionOptionsFor('Charmander', 15, 0)).toEqual([]);
        const at16 = evolutionOptionsFor('Charmander', 16, 0);
        expect(at16.map(o => o.toSpecies)).toEqual(['Charmeleon']);
        expect(at16[0].condition).toBe('level');
        expect(at16[0].evoLevel).toBe(16);
        expect(at16[0].toDexNo).toBe(5);
    });

    it('non-level conditions (stones, trade, friendship) need a Luminous Ribbon', () => {
        // Eevee: all stone/friendship/location branches
        expect(evolutionOptionsFor('Eevee', 50, 0)).toEqual([]);
        const branches = evolutionOptionsFor('Eevee', 5, 1);
        expect(branches.length).toBeGreaterThanOrEqual(8);
        expect(branches.every(o => o.condition === 'ribbon')).toBe(true);
        expect(branches.map(o => o.toSpecies)).toContain('Vaporeon');
        expect(branches.map(o => o.toSpecies)).toContain('Sylveon');

        // Kadabra → Alakazam is a trade evolution
        const kadabra = evolutionOptionsFor('Kadabra', 40, 1);
        expect(kadabra.map(o => o.toSpecies)).toEqual(['Alakazam']);
        expect(kadabra[0].condition).toBe('ribbon');
    });

    it('final stages and unknown species have no options', () => {
        expect(evolutionOptionsFor('Charizard', 100, 5)).toEqual([]);
        expect(evolutionOptionsFor('NotARealPokemon', 50, 5)).toEqual([]);
    });

    it('past-gen species evolve too (all-gens support)', () => {
        const rattata = evolutionOptionsFor('Rattata', 20, 0);
        expect(rattata.map(o => o.toSpecies)).toEqual(['Raticate']);
    });

    it('PMD level table wins: Zubat → Golbat is level-gated at 22, not a ribbon', () => {
        // Mainline: Zubat → Golbat is friendship (no evoLevel) → would be ribbon.
        // EoS makes it level 22, even with a ribbon in the bag.
        expect(evolutionOptionsFor('Zubat', 21, 5)).toEqual([]); // not yet 22
        const at22 = evolutionOptionsFor('Zubat', 22, 5);
        expect(at22.map(o => o.toSpecies)).toEqual(['Golbat']);
        expect(at22[0].condition).toBe('level');
        expect(at22[0].evoLevel).toBe(22);
    });
});
