import { describe, expect, it } from 'vitest';
import { pmdGenerations } from '../../../shared/lib/pokemon-data/pmd-generations';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from './friend-areas.config';
import { ZONE_REGISTRY } from './zone-registry.generated';

describe('Rescue Team friend-area data', () => {
    const dex = pmdGenerations.get(9).species;

    it('assigns every one of the 386 original species, with no later species', () => {
        const originals = [...dex].filter(species =>
            species.num >= 1 && species.num <= 386 && species.name === species.baseSpecies,
        );
        expect(originals).toHaveLength(386);
        for (const species of originals) {
            expect(RT_FRIEND_AREA_BY_SPECIES[species.name], species.name).toBeDefined();
        }
        // 386 species + 27 additional Unown forms, as in original RT.
        expect(Object.keys(RT_FRIEND_AREA_BY_SPECIES)).toHaveLength(413);
        for (const name of Object.keys(RT_FRIEND_AREA_BY_SPECIES)) {
            const species = dex.get(name);
            expect(species?.name, name).toBe(name);
            expect(species!.num, name).toBeLessThanOrEqual(386);
            expect(species!.num, name).toBeGreaterThan(0);
        }
    });

    it('pins the verified starter assignments rather than the brief\'s guesses', () => {
        expect(RT_FRIEND_AREA_BY_SPECIES).toMatchObject({
            Bulbasaur: 'beau-plains',
            Chikorita: 'beau-plains',
            Treecko: 'overgrown-forest',
            Charmander: 'mt-cleft',
            Cyndaquil: 'scorched-plains',
            Torchic: 'scorched-plains',
            Squirtle: 'turtleshell-pond',
            Psyduck: 'turtleshell-pond',
            Totodile: 'rub-a-dub-river',
            Mudkip: 'peanut-swamp',
            Pikachu: 'energetic-forest',
            Meowth: 'energetic-forest',
            Skitty: 'energetic-forest',
            Machop: 'mt-discipline',
            Cubone: 'mt-deepgreen',
            Eevee: 'transform-forest',
            Vulpix: 'darkness-ridge',
            Phanpy: 'safari',
            Donphan: 'safari',
        });
    });

    it('uses only registered friend areas, never the spring or a boss arena', () => {
        const homes = new Set<string>(ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area').map(zone => zone.slug));
        for (const zone of [...Object.values(RT_FRIEND_AREA_BY_SPECIES), ...Object.values(TYPE_FALLBACK_ZONE)]) {
            expect(homes.has(zone!), zone).toBe(true);
            expect(zone).not.toBe('spring');
        }
        // 57 original habitats; the 58th painting is Seafloor Cave glowing.
        const assigned = new Set(Object.values(RT_FRIEND_AREA_BY_SPECIES));
        expect(assigned.size).toBe(57);
        expect(assigned.has('seafloor-cave-glowing')).toBe(false);
    });

    it('provides a safe fallback for every primary Pokémon type', () => {
        // Also cover Stellar (Terastal) and the dex's unknown-type sentinel.
        const types = [...pmdGenerations.get(9).types].map(type => type.name);
        types.push('???');
        expect(Object.keys(TYPE_FALLBACK_ZONE).sort()).toEqual(types.sort());
    });
});
