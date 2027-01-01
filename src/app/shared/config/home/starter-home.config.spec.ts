import { describe, expect, it } from 'vitest';
import { HOUSES, drawableHouse, getHouse, houseForTier, sanitizeHouseId } from './house-registry';
import { starterTerrainFor } from './starter-home.config';
import { PARTNER_CANDIDATES } from '../../../features/story/config/partner-registry';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../zones/friend-areas.config';
import { CAMP_IDS, nearestCamp } from '../terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../lib/camp-housing/camps.config';
import { friendAreaFor } from '../zones/friend-area';
import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';

/** The partner's own friend area: its own RT row, then its own primary type. */
function partnerZone(species: string): string | undefined {
    const primary = getPMDSpecies(species)?.types[0];
    return RT_FRIEND_AREA_BY_SPECIES[species] ?? (primary && TYPE_FALLBACK_ZONE[primary]);
}

describe('starterTerrainFor — the ground follows the partner, onto a camp (owner 2026-10-13, 2026-11-05)', () => {
    it('places every partner the pick can hand out on the camp nearest its own friend area', () => {
        const table = Object.fromEntries(PARTNER_CANDIDATES.map(species => [species, [partnerZone(species), starterTerrainFor(species)]]));
        expect(table).toEqual({
            Bulbasaur: ['beau-plains', 'forest'],
            Charmander: ['mt-cleft', 'cliff'],
            Squirtle: ['turtleshell-pond', 'spring'],
            Pikachu: ['energetic-forest', 'forest'],
            Vulpix: ['darkness-ridge', 'cliff'],
            Meowth: ['energetic-forest', 'forest'],
            Psyduck: ['turtleshell-pond', 'spring'],
            Machop: ['mt-discipline', 'cliff'],
            Cubone: ['mt-deepgreen', 'cliff'],
            Eevee: ['transform-forest', 'forest'],
            Chikorita: ['beau-plains', 'forest'],
            Cyndaquil: ['scorched-plains', 'cliff'],
            Totodile: ['rub-a-dub-river', 'spring'],
            Treecko: ['overgrown-forest', 'forest'],
            Torchic: ['scorched-plains', 'cliff'],
            Mudkip: ['peanut-swamp', 'spring'],
            Skitty: ['energetic-forest', 'forest'],
            Turtwig: ['beau-plains', 'forest'],
            Chimchar: ['scorched-plains', 'cliff'],
            Piplup: ['turtleshell-pond', 'spring'],
            Munchlax: ['energetic-forest', 'forest'],
            Riolu: ['mt-discipline', 'cliff'],
            Shinx: ['energetic-forest', 'forest'],
            Phanpy: ['safari', 'forest'],
            Snivy: ['beau-plains', 'forest'],
            Tepig: ['scorched-plains', 'cliff'],
            Oshawott: ['turtleshell-pond', 'spring'],
            Axew: ['dragon-cave', 'cavestop'],
            Chespin: ['beau-plains', 'forest'],
            Fennekin: ['scorched-plains', 'cliff'],
            Froakie: ['turtleshell-pond', 'spring'],
        });
    });

    it('only ever grants one of the four camps, never a home zone', () => {
        for (const species of PARTNER_CANDIDATES) {
            const ground = starterTerrainFor(species);
            expect(CAMP_IDS, species).toContain(ground);
            expect(FRIEND_AREA_SLUGS as readonly string[], species).not.toContain(ground);
            expect(ground, species).toBe(nearestCamp(partnerZone(species)!));
        }
    });

    it('reads the partner\'s OWN row and type, never an ancestor\'s', () => {
        // Leafeon has no RT row; its ancestor Eevee does (Transform Forest),
        // which is where `friendAreaFor()`'s walk takes it. The ground goes
        // by Leafeon's own Grass type instead: Beau Plains, so the forest.
        expect(RT_FRIEND_AREA_BY_SPECIES['Leafeon']).toBeUndefined();
        expect(RT_FRIEND_AREA_BY_SPECIES['Eevee']).toBe('transform-forest');
        expect(friendAreaFor('Leafeon')).toBe('transform-forest');
        expect(TYPE_FALLBACK_ZONE.Grass).toBe('beau-plains');
        expect(starterTerrainFor('Leafeon')).toBe(nearestCamp('beau-plains'));
        expect(starterTerrainFor('Leafeon')).toBe('forest');
    });

    it.each([
        ['Cryogonal', 'Ice', 'frigid-cavern', 'cliff'],
        ['Trubbish', 'Poison', 'poison-swamp', 'spring'],
        ['Rookidee', 'Flying', 'flyaway-forest', 'forest'],
        ['Munna', 'Psychic', 'sky-blue-plains', 'forest'],
        ['Roggenrola', 'Rock', 'boulder-cave', 'cavestop'],
        ['Klink', 'Steel', 'magnetic-quarry', 'cliff'],
        ['Milcery', 'Fairy', 'sky-blue-plains', 'forest'],
    ] as const)('uses %s own primary %s type: %s, so the %s camp', (species, primary, zone, camp) => {
        expect(RT_FRIEND_AREA_BY_SPECIES[species], species).toBeUndefined();
        expect(getPMDSpecies(species)?.types[0], species).toBe(primary);
        expect(TYPE_FALLBACK_ZONE[primary]).toBe(zone);
        expect(starterTerrainFor(species)).toBe(camp);
    });

    it('puts Snorunt, from Frigid Cavern, on the Cliff', () => {
        expect(RT_FRIEND_AREA_BY_SPECIES['Snorunt']).toBe('frigid-cavern');
        expect(starterTerrainFor('Snorunt')).toBe('cliff');
    });

    it('has a camp for every normal primary-type fallback', () => {
        // These dex sentinels are not normal species primary types.
        for (const [type, zone] of Object.entries(TYPE_FALLBACK_ZONE)) {
            if (type === '???' || type === 'Stellar') continue;
            expect(CAMP_IDS, type).toContain(nearestCamp(zone));
        }
    });

    it('puts Articuno by its own RT row, Legendary Island, not the Ice type fallback', () => {
        // Articuno is not a quiz partner, so no shipped team moves. Its own
        // row (an island, so the spring) wins over the Ice fallback (snow).
        expect(PARTNER_CANDIDATES as readonly string[]).not.toContain('Articuno');
        expect(RT_FRIEND_AREA_BY_SPECIES['Articuno']).toBe('legendary-island');
        expect(TYPE_FALLBACK_ZONE.Ice).toBe('frigid-cavern');
        expect(starterTerrainFor('Articuno')).toBe('spring');
    });

    it('gives nothing for no partner or a name the dex does not know', () => {
        expect(starterTerrainFor(undefined)).toBeUndefined();
        expect(starterTerrainFor('')).toBeUndefined();
        expect(starterTerrainFor('Nonesuch')).toBeUndefined();
    });
});

describe('house-registry — what stands at each tier', () => {
    it('is four structures, and a tent at tier 0 whatever was picked', () => {
        expect(HOUSES.map(house => house.id)).toEqual(['tent', 'house', 'dome', 'hut']);
        for (const house of HOUSES) expect(houseForTier(house.id, 0).id).toBe('tent');
    });

    it('is the plain house for a tent, or a structure of a higher tier', () => {
        expect(houseForTier('tent', 1).id).toBe('house');
        expect(houseForTier('dome', 1).id).toBe('house');
        expect(houseForTier('dome', 2).id).toBe('dome');
        expect(houseForTier('hut', 2).id).toBe('house');
    });

    it.each(['tent_pikachu', 'h1s04', 'h1s99', 'nonesuch', 7, undefined])('reads %s, as a build with a starter\'s own tent and house sent it, as the plain ones', sent => {
        expect(sanitizeHouseId(sent)).toBe('house');
        expect(houseForTier(sanitizeHouseId(sent), 0).id).toBe('tent');
        expect(houseForTier(sanitizeHouseId(sent), 3).id).toBe('house');
    });
});

describe('house-registry — the accepted V2 house and its legacy painting', () => {
    const house = getHouse('house')!;
    const legacy = house.visual!.legacy;

    it('points the house row at the accepted V2 day key without moving id, tier, style or footprint', () => {
        expect(house).toMatchObject({
            id: 'house', sheet: 'House_Normal_V2.None', art: { w: 112, h: 112 }, footprint: { w: 5, h: 3 },
            minTier: 1, style: 'house', nameKey: 'story.home.house.house.name',
        });
        expect(house.visual).toMatchObject({ day: house.sheet, night: 'House_Normal_V2.Night' });
        expect(HOUSES.map(row => row.id).filter(id => id === 'house')).toHaveLength(1);
        expect(houseForTier('house', 1)).toBe(house);
    });

    it('keeps a complete legacy House_Normal.None definition with no visual of its own', () => {
        expect(legacy).toEqual({
            id: 'house', sheet: 'House_Normal.None', art: { w: 112, h: 112 }, footprint: { w: 5, h: 3 },
            minTier: 1, style: 'house', nameKey: 'story.home.house.house.name',
        });
        expect(legacy.visual).toBeUndefined();
        expect(legacy.art).not.toBe(house.art);
        expect(legacy.footprint).not.toBe(house.footprint);
    });

    it('draws the legacy painting while the replacement is absent, in one step', () => {
        const asked: string[] = [];
        const exists = (live: string[]) => (sheet: string) => { asked.push(sheet); return live.includes(sheet); };
        expect(drawableHouse(house, exists(['House_Normal.None']))).toBe(legacy);
        expect(asked).toEqual(['House_Normal_V2.None']);
        // Neither sheet: still the legacy definition (no recursion, no tent), and
        // the scene's own missing-sheet rule decides what to draw.
        expect(drawableHouse(house, () => false)).toBe(legacy);
        expect(drawableHouse(house, exists(['House_Normal_V2.None']))).toBe(house);
        // A day-only replacement is the replacement: the night sheet is not drawableHouse's question.
        expect(drawableHouse(house, sheet => sheet === 'House_Normal_V2.None')).toBe(house);
        expect(drawableHouse(legacy, () => false)).toBe(legacy);
    });

    it('keeps the missing dome and hut exactly as before', () => {
        for (const id of ['dome', 'hut'] as const) {
            const row = getHouse(id)!;
            expect(row.visual).toBeUndefined();
            expect(drawableHouse(row, () => false)).toBe(row);
        }
        // Only the house carries authored sheets.
        for (const row of HOUSES.filter(candidate => candidate.id !== 'house')) {
            expect(row.visual).toBeUndefined();
        }
    });
});
