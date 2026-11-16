import { EVOLUTION_EDGES, REGISTER_SPECIES_DEX, registerEvolution } from '@singularity/pmd-contracts';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { evolutionOptionsFor, evolutionTargets } from './evolution';

describe('evolution engine (doc 12)', () => {
    it('level evolutions gate on the dex evoLevel', () => {
        expect(evolutionOptionsFor('Charmander', 15, 0)).toEqual([]);
        const at16 = evolutionOptionsFor('Charmander', 16, 0);
        expect(at16.map(o => o.toSpecies)).toEqual(['Charmeleon']);
        expect(at16[0].condition).toBe('level');
        expect(at16[0].evoLevel).toBe(16);
        expect(at16[0].toDexNo).toBe(5);
    });

    it('Eevee branches map to their specific EoS methods (stones / IQ)', () => {
        // No items/IQ → only the gen-6 Sylveon (not in EoS) via generic ribbon.
        const bare = evolutionOptionsFor('Eevee', 30, 1);
        expect(bare.map(o => o.toSpecies)).toEqual(['Sylveon']);
        expect(bare[0].condition).toBe('ribbon');
        // Stones → the elemental eeveelutions as item evos.
        const stones = evolutionOptionsFor('Eevee', 30, 0, 0, ['water_stone', 'fire_stone']);
        expect(stones.map(o => o.toSpecies)).toEqual(
            expect.arrayContaining(['Vaporeon', 'Flareon']),
        );
        expect(stones.every(o => o.condition === 'item')).toBe(true);
        // IQ + ribbon → Espeon / Umbreon.
        const iq = evolutionOptionsFor('Eevee', 30, 2, 100);
        expect(iq.map(o => o.toSpecies)).toEqual(expect.arrayContaining(['Espeon', 'Umbreon']));
    });

    it('Kadabra → Alakazam is a Link Cable evolution (PMD trade → Link Cable)', () => {
        expect(evolutionOptionsFor('Kadabra', 40, 1)).toEqual([]); // no Link Cable
        const evo = evolutionOptionsFor('Kadabra', 40, 0, 0, ['link_cable']);
        expect(evo.map(o => o.toSpecies)).toEqual(['Alakazam']);
        expect(evo[0].condition).toBe('item');
        expect(evo[0].evoItem).toBe('link_cable');
    });

    it('final stages and unknown species have no options', () => {
        expect(evolutionOptionsFor('Charizard', 100, 5)).toEqual([]);
        expect(evolutionOptionsFor('NotARealPokemon', 50, 5)).toEqual([]);
    });

    it('past-gen species evolve too (all-gens support)', () => {
        const rattata = evolutionOptionsFor('Rattata', 20, 0);
        expect(rattata.map(o => o.toSpecies)).toEqual(['Raticate']);
    });

    it('gender evolution: Burmy → Wormadam (Female) / Mothim (Male) at level 20', () => {
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], 'F').map(o => o.toSpecies)).toEqual([
            'Wormadam',
        ]);
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], 'M').map(o => o.toSpecies)).toEqual([
            'Mothim',
        ]);
        expect(evolutionOptionsFor('Burmy', 19, 0, 0, [], [], 'F')).toEqual([]); // below level
        expect(evolutionOptionsFor('Burmy', 20, 0, 0, [], [], undefined)).toEqual([]); // no gender
    });

    it('move evolution: Lickitung → Lickilicky needs Rollout known', () => {
        expect(evolutionOptionsFor('Lickitung', 40, 0, 0, [], [])).toEqual([]); // doesn't know it
        expect(
            evolutionOptionsFor('Lickitung', 40, 0, 0, [], ['Rollout']).map(o => o.toSpecies),
        ).toEqual(['Lickilicky']);
    });

    it('PMD item evolution: Pikachu → Raichu needs a Thunderstone in the bag', () => {
        expect(evolutionOptionsFor('Pikachu', 20, 5, 0, [])).toEqual([]); // no stone
        const evo = evolutionOptionsFor('Pikachu', 20, 0, 0, ['thunderstone']);
        expect(evo.map(o => o.toSpecies)).toEqual(['Raichu']);
        expect(evo[0].condition).toBe('item');
        expect(evo[0].evoItem).toBe('thunderstone');
        expect(evo[0].evoItemName).toBe('Thunderstone');
    });

    it('item evolution needing a Link Cable (Machoke → Machamp)', () => {
        expect(evolutionOptionsFor('Machoke', 40, 5, 0, [])).toEqual([]);
        expect(
            evolutionOptionsFor('Machoke', 40, 0, 0, ['link_cable']).map(o => o.toSpecies),
        ).toEqual(['Machamp']);
    });

    it('PMD IQ evolution: Golbat → Crobat needs 200 IQ (the Gummi payoff)', () => {
        // Below the threshold → no option (even with ribbons in the bag).
        expect(evolutionOptionsFor('Golbat', 40, 5, 199)).toEqual([]);
        const evo = evolutionOptionsFor('Golbat', 40, 5, 200);
        expect(evo.map(o => o.toSpecies)).toEqual(['Crobat']);
        expect(evo[0].condition).toBe('iq');
        expect(evo[0].iqReq).toBe(200);
    });

    it('IQ evolution needing a ribbon (Riolu → Lucario: 100 IQ + Sun Ribbon)', () => {
        // Enough IQ but no ribbon → not offered
        expect(evolutionOptionsFor('Riolu', 20, 0, 100)).toEqual([]);
        const evo = evolutionOptionsFor('Riolu', 20, 1, 100);
        expect(evo.map(o => o.toSpecies)).toEqual(['Lucario']);
        expect(evo[0].condition).toBe('ribbon'); // consumes the ribbon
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

/**
 * The Guild Register accepts a registered Pokémon's evolution only along
 * `EVOLUTION_EDGES`, a table generated from `evolutionTargets`. If the two
 * drift, an evolution the Spring offers becomes a save the server refuses
 * whole — the prod 400 of 2026-09-28 — or the server accepts one the game
 * cannot make. Regenerate with `pnpm run generate:evolution-edges`.
 */
describe('evolution edges shared with the Guild Register', () => {
    const allSpecies = [...pmdGenerations.get(9).species].map(species => species.name);

    it('every evolution the Spring can make is one the register accepts, with the same dex number', () => {
        const missing: string[] = [];
        for (const from of allSpecies) {
            for (const { toSpecies, toDexNo } of evolutionTargets(from)) {
                const edge = EVOLUTION_EDGES[toSpecies];
                if (edge?.dexNo !== toDexNo || !edge.from.includes(from)) {
                    missing.push(`${from} → ${toSpecies} #${toDexNo}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });

    it('the register accepts nothing the Spring cannot make', () => {
        const extra: string[] = [];
        for (const [to, { dexNo, from }] of Object.entries(EVOLUTION_EDGES)) {
            for (const source of from) {
                const real = evolutionTargets(source).some(
                    target => target.toSpecies === to && target.toDexNo === dexNo,
                );
                if (!real) extra.push(`${source} → ${to} #${dexNo}`);
            }
        }
        expect(extra).toEqual([]);
    });

    it('offers only targets from that same edge list', () => {
        // A generous context: every condition the Spring checks is satisfied
        // somewhere across these, so the options cover every edge kind.
        const bag = ['water_stone', 'fire_stone', 'thunderstone', 'link_cable', 'dawn_stone'];
        for (const species of ['Eevee', 'Kirlia', 'Burmy', 'Pikachu', 'Charmander', 'Snivy']) {
            for (const gender of ['M', 'F'] as const) {
                const targets = evolutionTargets(species).map(t => t.toSpecies);
                const offered = evolutionOptionsFor(species, 100, 5, 999, bag, [], gender);
                for (const option of offered) expect(targets).toContain(option.toSpecies);
            }
        }
    });

    it('every mintable species can be evolved to the end of its line and still be accepted', () => {
        // A registered starter or partner, evolved once or twice — possibly
        // twice between two syncs — is compared against what it was minted as.
        for (const minted of Object.keys(REGISTER_SPECIES_DEX)) {
            const queue = evolutionTargets(minted);
            while (queue.length > 0) {
                const { toSpecies, toDexNo } = queue.shift()!;
                expect(registerEvolution(minted, toSpecies), `${minted} → ${toSpecies}`).toEqual({
                    species: toSpecies,
                    dexNo: toDexNo,
                });
                queue.push(...evolutionTargets(toSpecies));
            }
        }
    });
});
