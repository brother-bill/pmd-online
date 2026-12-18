import { EVOLUTION_EDGES, registerEvolution } from '@singularity/pmd-contracts';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import {
    evolutionFitFor,
    evolutionNeedsFor,
    evolutionOptionsFor,
    regionalEvolutionTargets,
} from './evolution';
import { REGIONAL_SPRINGS, formRegionOf, regionalSpringAt, regionalSpringFor } from './regional-evolution';

const dex = () => pmdGenerations.get(9);
const COAST = 'the-sealed-coast';
const SKY = 'the-spine-of-the-sky';
const CROWN = 'the-hollow-crown';

/**
 * Regional evolutions at the Luminous Springs of other regions (Discord,
 * 2026-12-10, epic #84): a stage evolves into its regional form only at the
 * Spring in that form's region, and the town's Spring offers the usual form.
 */
describe('regional Springs (REGIONAL_SPRINGS)', () => {
    it('reads a regional form off its forme, never a battle state or a Totem', () => {
        expect(formRegionOf(dex().species.get('Raichu-Alola')!)).toBe('Alola');
        expect(formRegionOf(dex().species.get('Tauros-Paldea-Combat')!)).toBe('Paldea');
        expect(formRegionOf(dex().species.get('Raichu')!)).toBeNull();
        expect(formRegionOf(dex().species.get('Darmanitan-Galar-Zen')!)).toBeNull();
        expect(formRegionOf(dex().species.get('Meowstic-F')!)).toBeNull();
        const totem = dex().species.get('Raticate-Alola-Totem');
        if (totem) expect(formRegionOf(totem)).toBeNull();
    });

    it('puts each form region on one game region, Alola on the Sealed Coast (the owner’s call)', () => {
        expect(REGIONAL_SPRINGS.map(spring => [spring.form, spring.regionId])).toEqual([
            ['Alola', COAST],
            ['Hisui', SKY],
            ['Galar', CROWN],
        ]);
        expect(new Set(REGIONAL_SPRINGS.map(spring => spring.regionId)).size).toBe(REGIONAL_SPRINGS.length);
        for (const spring of REGIONAL_SPRINGS) {
            expect(REGIONS.some(region => region.id === spring.regionId), spring.regionId).toBe(true);
        }
        expect(regionalSpringAt(COAST)?.form).toBe('Alola');
        expect(regionalSpringAt(null)).toBeNull();
        expect(regionalSpringAt('the-hometown-wilds')).toBeNull();
    });

    it('has a Spring for every regional form the dex evolves into, so no evolution is silently missing', () => {
        const homeless: string[] = [];
        for (const species of dex().species) {
            for (const evo of species.evos ?? []) {
                const evolved = dex().species.get(evo);
                if (evolved && formRegionOf(evolved) && !regionalSpringFor(evolved)) homeless.push(`${species.name} → ${evo}`);
            }
        }
        expect(homeless).toEqual([]);
    });

    it('covers every evolution the request named, from the usual stage', () => {
        const named: [string, string, string][] = [
            ['Pikachu', 'Raichu-Alola', COAST],
            ['Exeggcute', 'Exeggutor-Alola', COAST],
            ['Cubone', 'Marowak-Alola', COAST],
            ['Koffing', 'Weezing-Galar', CROWN],
            ['Quilava', 'Typhlosion-Hisui', SKY],
            ['Dewott', 'Samurott-Hisui', SKY],
            ['Dartrix', 'Decidueye-Hisui', SKY],
            ['Petilil', 'Lilligant-Hisui', SKY],
            ['Rufflet', 'Braviary-Hisui', SKY],
            ['Bergmite', 'Avalugg-Hisui', SKY],
        ];
        for (const [from, to, regionId] of named) {
            expect(regionalEvolutionTargets(from), from).toContainEqual({
                toSpecies: to,
                toDexNo: dex().species.get(to)!.num,
                regionId,
            });
        }
    });

    it('puts every regional edge, from a usual form, in the table the Guild Register accepts', () => {
        // #6996: the register takes the pair without its region (a registered
        // Cubone evolved into Marowak-Alola at Saltlight); the Spring alone
        // decides where it is offered.
        const missing: string[] = [];
        for (const species of dex().species) {
            for (const { toSpecies, toDexNo } of regionalEvolutionTargets(species.name)) {
                expect(formRegionOf(species), `${species.name} → ${toSpecies}`).toBeNull();
                const edge = EVOLUTION_EDGES[toSpecies];
                if (edge?.dexNo !== toDexNo || !edge.from.includes(species.name)) {
                    missing.push(`${species.name} → ${toSpecies} #${toDexNo}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });
});

describe('evolving into a regional form', () => {
    it('takes the usual form’s requirement: a Thunderstone for Raichu-Alola, level 28 for Marowak-Alola', () => {
        expect(evolutionOptionsFor('Pikachu', 20, 0, 0, [], [], undefined, { springRegion: COAST })).toEqual([]);
        const pikachu = evolutionOptionsFor('Pikachu', 20, 0, 0, ['thunderstone'], [], undefined, { springRegion: COAST });
        expect(pikachu.map(option => option.toSpecies)).toEqual(['Raichu', 'Raichu-Alola']);
        expect(pikachu[1]).toMatchObject({
            toDexNo: 26,
            toTypes: ['Electric', 'Psychic'],
            condition: 'item',
            evoItem: 'thunderstone',
            regionId: COAST,
        });
        expect(pikachu[0].regionId).toBeUndefined();
        expect(evolutionOptionsFor('Cubone', 27, 0, 0, [], [], undefined, { springRegion: COAST })).toEqual([]);
        expect(
            evolutionOptionsFor('Cubone', 28, 0, 0, [], [], undefined, { springRegion: COAST }).map(o => o.toSpecies),
        ).toEqual(['Marowak', 'Marowak-Alola']);
    });

    it('is never offered at the town’s Spring, nor at another region’s', () => {
        for (const site of [{}, { springRegion: null }, { springRegion: CROWN }]) {
            expect(evolutionOptionsFor('Quilava', 50, 5, 0, [], [], undefined, site).map(o => o.toSpecies)).toEqual([
                'Typhlosion',
            ]);
        }
        expect(evolutionOptionsFor('Quilava', 50, 5, 0, [], [], undefined, { springRegion: SKY }).map(o => o.toSpecies)).toEqual([
            'Typhlosion',
            'Typhlosion-Hisui',
        ]);
    });

    it('names the Spring for a regional form the member is ready for, and only then', () => {
        expect(evolutionNeedsFor('Cubone', 12, 0)).toEqual([]);
        expect(evolutionNeedsFor('Cubone', 28, 0)).toEqual([
            { toSpecies: 'Marowak-Alola', toDexNo: 105, need: 'region', regionId: COAST },
        ]);
        // Not ready for either: the usual need, and nothing about Alola.
        expect(evolutionNeedsFor('Pikachu', 20, 0).map(need => need.need)).toEqual(['item']);
        // At its Spring a regional form needs what the usual form needs.
        expect(evolutionNeedsFor('Pikachu', 20, 0, 0, [], [], undefined, { springRegion: COAST })).toEqual([
            { toSpecies: 'Raichu', toDexNo: 26, need: 'item', item: 'thunderstone' },
            { toSpecies: 'Raichu-Alola', toDexNo: 26, need: 'item', item: 'thunderstone' },
        ]);
    });

    it('evolves a regional form further at any Spring, as a usual edge (Vulpix-Alola, Slowpoke-Galar, Sliggoo-Hisui)', () => {
        for (const site of [{}, { springRegion: COAST }, { springRegion: CROWN }]) {
            const vulpix = evolutionOptionsFor('Vulpix-Alola', 30, 1, 0, [], [], undefined, site);
            expect(vulpix).toMatchObject([{ toSpecies: 'Ninetales-Alola', condition: 'ribbon' }]);
            expect(vulpix[0].regionId).toBeUndefined();
        }
        expect(regionalEvolutionTargets('Vulpix-Alola')).toEqual([]);
        expect(evolutionNeedsFor('Vulpix-Alola', 30, 0)).toEqual([
            { toSpecies: 'Ninetales-Alola', toDexNo: 38, need: 'ribbon' },
        ]);
        expect(evolutionOptionsFor('Slowpoke-Galar', 40, 1).map(o => o.toSpecies)).toEqual(['Slowbro-Galar', 'Slowking-Galar']);
        expect(evolutionOptionsFor('Sliggoo-Hisui', 49, 0)).toEqual([]);
        expect(evolutionOptionsFor('Sliggoo-Hisui', 50, 0).map(o => o.toSpecies)).toEqual(['Goodra-Hisui']);
    });

    it('holds back what the Guild Register refuses, as a `register` need, here or elsewhere once ready', () => {
        const usualOnly = { accepts: (to: string) => to === 'Raichu' };
        const coast = { springRegion: COAST, ...usualOnly };
        expect(evolutionOptionsFor('Pikachu', 20, 0, 0, ['thunderstone'], [], undefined, coast).map(o => o.toSpecies)).toEqual([
            'Raichu',
        ]);
        expect(evolutionNeedsFor('Pikachu', 20, 0, 0, ['thunderstone'], [], undefined, coast)).toEqual([
            { toSpecies: 'Raichu-Alola', toDexNo: 26, need: 'register' },
        ]);
        expect(evolutionNeedsFor('Pikachu', 20, 0, 0, ['thunderstone'], [], undefined, usualOnly)).toEqual([
            { toSpecies: 'Raichu-Alola', toDexNo: 26, need: 'register' },
        ]);
        expect(evolutionNeedsFor('Pikachu', 20, 0, 0, [], [], undefined, usualOnly).map(need => need.need)).toEqual(['item']);
    });

    it('never offers a registered Pokémon, at any Spring, an evolution the real register refuses', () => {
        const bag = ['water_stone', 'fire_stone', 'thunderstone', 'leaf_stone', 'moon_stone', 'sun_stone', 'link_cable', 'dawn_stone'];
        const refused: string[] = [];
        for (const species of dex().species) {
            for (const springRegion of [null, ...REGIONAL_SPRINGS.map(spring => spring.regionId)]) {
                const accepts = (to: string) => registerEvolution(species.name, to) !== null;
                for (const option of evolutionOptionsFor(species.name, 100, 5, 999, bag, [], undefined, { springRegion, accepts })) {
                    if (registerEvolution(species.name, option.toSpecies) === null) refused.push(`${species.name} → ${option.toSpecies}`);
                }
            }
        }
        expect(refused).toEqual([]);
    });

    it('leaves the bag’s Give list to the town’s Spring: a Thunderstone fits Pikachu for Raichu', () => {
        expect(evolutionFitFor('Pikachu', 'thunderstone', 20).ready).toEqual(['Raichu']);
    });
});
