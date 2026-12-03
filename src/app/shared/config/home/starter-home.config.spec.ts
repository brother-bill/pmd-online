import { describe, expect, it } from 'vitest';
import { QUIZ_CONFIG } from '../../../features/story/scenes/personality-quiz/game-config';
import { evolutionTargets } from '../../../features/dungeon/lib/progression/evolution';
import {
    HOUSES,
    heroHouseFor,
    drawableHouse,
    homeStructureFor,
    getHouse,
    houseForTier,
    isHeroHouse,
    isTentFamily,
    sanitizeHouseId,
    starterTentFor,
    starterTentSheets,
} from './house-registry';
import {
    STARTER_HOMES_AWAITING_ART,
    STARTER_HOME_FAMILIES,
    STARTER_HOME_FAMILIES_AWAITING_ART,
    STARTER_HOME_THEMES,
    awaitedStarterHomeSheets,
    starterHomeTheme,
    starterTerrainFor,
} from './starter-home.config';
import { PARTNER_CANDIDATES } from '../../../features/story/config/partner-registry';
import { QUIZ_STARTER_SPECIES } from '../../../features/story/scenes/personality-quiz/quiz-sitting';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from '../zones/friend-areas.config';
import { CAMP_IDS, nearestCamp } from '../terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../lib/camp-housing/camps.config';
import { friendAreaFor } from '../zones/friend-area';
import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';

/** Every species `species` can ever become, itself included. */
function line(species: string): string[] {
    const out = [species];
    for (const { toSpecies } of evolutionTargets(species)) out.push(...line(toSpecies));
    return out;
}

/** The nature table's first column: the starters the themed tents were drawn for. */
function firstColumn(): Set<string> {
    return new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[0]));
}

describe('starter-home.config — one tent per starter line (#1583, part 4)', () => {
    it('has a theme for every first-column quiz starter, and no other', () => {
        // The themed tents were drawn for the first species of each nature's pair.
        const starters = new Set(
            Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[0]),
        );
        expect(starters.size).toBe(16);
        for (const starter of starters) expect(starterHomeTheme(starter), starter).toBe(starter.toLowerCase());
        expect(STARTER_HOME_THEMES.map(theme => STARTER_HOME_FAMILIES[theme].find(s => starters.has(s))))
            .toEqual(STARTER_HOME_THEMES.map(theme => `${theme[0].toUpperCase()}${theme.slice(1)}`));
    });

    it('leaves the three second-column-only starters on the plain tent, until they have art', () => {
        // The player chooses either of a nature's pair (owner 2026-12-02), so
        // these three can be heroes now; no themed tent was drawn for them.
        const firstColumn = new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[0]));
        const secondOnly = [...new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[1]))]
            .filter(species => !firstColumn.has(species))
            .sort();
        expect(secondOnly).toEqual(['Eevee', 'Skitty', 'Vulpix']);
        for (const species of secondOnly) {
            expect(STARTER_HOMES_AWAITING_ART, species).toContain(species);
            expect(starterHomeTheme(species), species).toBeUndefined();
        }
    });

    it('waits for art for every free-pick hero: the eleven partners no pair suggests (owner 2026-12-02)', () => {
        const pairs = new Set(Object.values(QUIZ_CONFIG.nature_to_pokemon).flat());
        const freePick = QUIZ_STARTER_SPECIES.filter(species => !pairs.has(species));
        expect(freePick).toEqual([
            'Axew', 'Cubone', 'Fennekin', 'Froakie', 'Machop', 'Meowth', 'Munchlax', 'Oshawott', 'Psyduck', 'Snivy', 'Tepig',
        ]);
        for (const species of freePick) {
            expect(STARTER_HOMES_AWAITING_ART, species).toContain(species);
            expect(starterHomeTheme(species), species).toBeUndefined();
        }
        // Fourteen lines in all wait for art, named for their starters, in the partner list's order.
        expect(STARTER_HOMES_AWAITING_ART).toEqual(PARTNER_CANDIDATES.filter(species => !firstColumn().has(species)));
        expect(STARTER_HOMES_AWAITING_ART).toHaveLength(14);
        expect(Object.keys(STARTER_HOME_FAMILIES_AWAITING_ART)).toEqual(STARTER_HOMES_AWAITING_ART.map(s => s.toLowerCase()));
    });

    it('gives every hero the choice can make a themed line or names the art it waits for, never both', () => {
        expect(QUIZ_STARTER_SPECIES).toHaveLength(30);
        const waiting = new Set<string>(STARTER_HOMES_AWAITING_ART);
        for (const species of QUIZ_STARTER_SPECIES) {
            expect(!!starterHomeTheme(species) !== waiting.has(species), species).toBe(true);
        }
        // A waiting species must be a hero: the list only shrinks as art lands.
        for (const species of waiting) expect(QUIZ_STARTER_SPECIES, species).toContain(species);
    });

    it('stands every stage of a waiting line in the plain tent, and the plain house from the deed', () => {
        // A Golduck hero is the Psyduck it was: no themed tent, never a blank plot.
        for (const [key, family] of Object.entries(STARTER_HOME_FAMILIES_AWAITING_ART)) {
            for (const species of family as readonly string[]) {
                const theme = starterHomeTheme(species);
                expect(theme, `${key}: ${species}`).toBeUndefined();
                expect(starterTentFor(species), species).toBeUndefined();
                expect(homeStructureFor('house', 0, theme).id, species).toBe('tent');
                expect(homeStructureFor('house', 1, theme).id, species).toBe('house');
            }
        }
    });

    it('names exactly the sheets a waiting line needs, the keys a themed line already draws from', () => {
        // The same three keys `house-registry.ts` builds for a line that has its art.
        for (const theme of STARTER_HOME_THEMES) {
            const species = `${theme[0].toUpperCase()}${theme.slice(1)}`;
            const house = heroHouseFor(theme);
            expect(awaitedStarterHomeSheets(species), theme).toEqual(
                [starterTentSheets()[STARTER_HOME_THEMES.indexOf(theme)], house.sheet, house.visual?.night],
            );
        }
        expect(awaitedStarterHomeSheets('Psyduck')).toEqual([
            'Tent_Psyduck.None', 'House_Hero_Psyduck_V1.None', 'House_Hero_Psyduck_V1.Night',
        ]);
        expect(STARTER_HOMES_AWAITING_ART.flatMap(awaitedStarterHomeSheets)).toHaveLength(42);
    });

    it('lists every stage of each line, themed or waiting, from its base, as evolutionTargets() walks it', () => {
        const families = { ...STARTER_HOME_FAMILIES, ...STARTER_HOME_FAMILIES_AWAITING_ART } as Record<string, readonly string[]>;
        expect(Object.keys(families)).toHaveLength(STARTER_HOME_THEMES.length + STARTER_HOMES_AWAITING_ART.length);
        for (const [theme, family] of Object.entries(families)) {
            // A wrong name would walk to nothing and pass the next check
            // vacuously, so every member must be a species the dex knows, and
            // the base must evolve (a branching line, Eevee's, ends on each of
            // its last eight).
            for (const species of family) expect(getPMDSpecies(species)?.name, species).toBe(species);
            expect(evolutionTargets(family[0]).length, family[0]).toBeGreaterThan(0);
            expect([...new Set(line(family[0]))].sort(), theme).toEqual([...family].sort());
        }
    });

    it('puts no species on two lines, themed or waiting', () => {
        const all = [
            ...STARTER_HOME_THEMES.flatMap(theme => STARTER_HOME_FAMILIES[theme]),
            ...Object.values(STARTER_HOME_FAMILIES_AWAITING_ART).flat(),
        ];
        expect(new Set(all).size).toBe(all.length);
    });

    it('follows the hero through evolution, and gives a stranger nothing', () => {
        expect(starterTentFor('Charizard')).toBe('tent_charmander');
        expect(starterTentFor('Pichu')).toBe('tent_pikachu');
        expect(starterTentFor('Lucario')).toBe('tent_riolu');
        expect(starterTentFor('Eevee')).toBeUndefined();
        expect(starterTentFor('Psyduck')).toBeUndefined();
        expect(starterTentFor('Greninja')).toBeUndefined();
        expect(starterTentFor(undefined)).toBeUndefined();
    });
});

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
            Cyndaquil: ['scorched-plains', 'canyon'],
            Totodile: ['rub-a-dub-river', 'spring'],
            Treecko: ['overgrown-forest', 'forest'],
            Torchic: ['scorched-plains', 'canyon'],
            Mudkip: ['peanut-swamp', 'spring'],
            Skitty: ['energetic-forest', 'forest'],
            Turtwig: ['beau-plains', 'forest'],
            Chimchar: ['scorched-plains', 'canyon'],
            Piplup: ['turtleshell-pond', 'spring'],
            Munchlax: ['energetic-forest', 'forest'],
            Riolu: ['mt-discipline', 'cliff'],
            Shinx: ['energetic-forest', 'forest'],
            Phanpy: ['safari', 'forest'],
            Snivy: ['beau-plains', 'forest'],
            Tepig: ['scorched-plains', 'canyon'],
            Oshawott: ['turtleshell-pond', 'spring'],
            Axew: ['dragon-cave', 'cavestop'],
            Fennekin: ['scorched-plains', 'canyon'],
            Froakie: ['turtleshell-pond', 'spring'],
        });
    });

    it('only ever grants one of the seven camps, never a home zone', () => {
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
        ['Cryogonal', 'Ice', 'frigid-cavern', 'snow'],
        ['Trubbish', 'Poison', 'poison-swamp', 'spring'],
        ['Rookidee', 'Flying', 'flyaway-forest', 'forest'],
        ['Munna', 'Psychic', 'sky-blue-plains', 'forest'],
        ['Roggenrola', 'Rock', 'boulder-cave', 'cavestop'],
        ['Klink', 'Steel', 'magnetic-quarry', 'canyon'],
        ['Milcery', 'Fairy', 'sky-blue-plains', 'forest'],
    ] as const)('uses %s own primary %s type: %s, so the %s camp', (species, primary, zone, camp) => {
        expect(RT_FRIEND_AREA_BY_SPECIES[species], species).toBeUndefined();
        expect(getPMDSpecies(species)?.types[0], species).toBe(primary);
        expect(TYPE_FALLBACK_ZONE[primary]).toBe(zone);
        expect(starterTerrainFor(species)).toBe(camp);
    });

    it('puts Snorunt, from Frigid Cavern, on the snowfield', () => {
        expect(RT_FRIEND_AREA_BY_SPECIES['Snorunt']).toBe('frigid-cavern');
        expect(starterTerrainFor('Snorunt')).toBe('snow');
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

describe('house-registry — the starter tents', () => {
    const tent = getHouse('tent')!;

    it('adds one row per theme: the tent\'s size and ground, its own sheet, art landed', () => {
        const rows = HOUSES.filter(house => house.id.startsWith('tent_'));
        expect(rows.map(row => row.id)).toEqual(STARTER_HOME_THEMES.map(theme => `tent_${theme}`));
        for (const row of rows) {
            expect(row.art).toEqual(tent.art);
            expect(row.footprint).toEqual(tent.footprint);
            expect(row.style).toBe('tent');
            expect(row.minTier).toBe(0);
            expect(row.awaitingArt).toBeUndefined();
            expect(row.nameKey).toBe(`story.home.house.${row.id}.name`);
            // The pmdHome field is z.string().max(32).
            expect(row.id.length).toBeLessThanOrEqual(32);
        }
        expect(getHouse('tent_charmander')!.sheet).toBe('Tent_Charmander.None');
        expect(starterTentSheets()).toEqual(rows.map(row => row.sheet));
        expect(isTentFamily('tent')).toBe(true);
        expect(isTentFamily('tent_piplup')).toBe(true);
        expect(isTentFamily('house')).toBe(false);
    });

    it('stands the passed or stored starter tent at tier 0, the plain tent otherwise', () => {
        // Passed: the hero's line, at home.
        expect(houseForTier('house', 0, 'tent_charmander').id).toBe('tent_charmander');
        expect(houseForTier('house', 0, starterTentFor('Charizard')).id).toBe('tent_charmander');
        // A hero on no line passes nothing: the plain tent.
        expect(houseForTier('house', 0, starterTentFor('Eevee')).id).toBe('tent');
        expect(houseForTier('dome', 0).id).toBe('tent');
        // Stored: a visitor's snapshot naming the tent the host stands in.
        expect(houseForTier('tent_pikachu', 0).id).toBe('tent_pikachu');
        // A non-tent never leaks through the tent slot.
        expect(houseForTier('house', 0, 'hut').id).toBe('tent');
    });

    it('makes any tent the plain house from the deed on', () => {
        expect(houseForTier('tent_pikachu', 1).id).toBe('house');
        expect(houseForTier('house', 1, 'tent_pikachu').id).toBe('house');
        expect(houseForTier('tent_mudkip', 3).id).toBe('house');
        expect(houseForTier('dome', 2, 'tent_mudkip').id).toBe('dome');
    });

    it('survives the wire, and an older build still draws a tent at tier 0', () => {
        expect(sanitizeHouseId('tent_pikachu')).toBe('tent_pikachu');
        // What a build without the row does: unknown → house → tent at 0.
        expect(houseForTier(sanitizeHouseId('tent_nonesuch'), 0).id).toBe('tent');
    });

    it('draws the plain tent while a starter tent has no art', () => {
        const themed = getHouse('tent_torchic')!;
        expect(drawableHouse(themed, () => false)).toBe(tent);
        expect(drawableHouse(themed, sheet => sheet === themed.sheet)).toBe(themed);
        // The other promises keep their own fallback (no structure drawn).
        const dome = getHouse('dome')!;
        expect(drawableHouse(dome, () => false)).toBe(dome);
        expect(drawableHouse(tent, () => false)).toBe(tent);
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
        expect(houseForTier('tent_pikachu', 2)).toBe(house);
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

    it('keeps the hero-themed tents and the missing dome and hut exactly as before', () => {
        const tent = getHouse('tent')!;
        const themed = getHouse('tent_bulbasaur')!;
        expect(drawableHouse(themed, sheet => sheet !== themed.sheet)).toBe(tent);
        expect(drawableHouse(themed, () => true)).toBe(themed);
        expect(houseForTier('house', 0, 'tent_bulbasaur')).toBe(themed);
        for (const id of ['dome', 'hut'] as const) {
            const row = getHouse(id)!;
            expect(row.visual).toBeUndefined();
            expect(drawableHouse(row, () => false)).toBe(row);
        }
        // Only the house and its sixteen hero designs (#2474, `hero-house.spec.ts`) carry authored sheets.
        for (const row of HOUSES.filter(candidate => candidate.id !== 'house' && !isHeroHouse(candidate.id))) {
            expect(row.visual).toBeUndefined();
        }
    });
});
