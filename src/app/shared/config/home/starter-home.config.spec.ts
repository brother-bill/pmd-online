import { describe, expect, it } from 'vitest';
import { QUIZ_CONFIG } from '../../../features/story/scenes/personality-quiz/game-config';
import { evolutionTargets } from '../../../features/dungeon/lib/progression/evolution';
import {
    HOUSES,
    drawableHouse,
    getHouse,
    homeStructureFor,
    houseForTier,
    isHeroHouse,
    isTentFamily,
    sanitizeHouseId,
    starterTentFor,
} from './house-registry';
import {
    STARTER_HOME_FAMILIES,
    STARTER_HOME_THEMES,
    starterHomeTheme,
    starterTerrainFor,
} from './starter-home.config';
import { CHOOSABLE_STARTER_SPECIES } from '../../../features/story/scenes/personality-quiz/quiz-sitting';
import { houseModelId, MODEL_REGISTRY } from '../model-registry';
import { PARTNER_CANDIDATES } from '../../../features/story/config/partner-registry';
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

describe('starter-home.config — the sixteen lines with their own 3D models (#1583, part 4)', () => {
    it('has a theme for every first-column quiz starter, and no other', () => {
        // The tent and house models were made for the first species of each nature's pair.
        const starters = new Set(
            Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[0]),
        );
        expect(starters.size).toBe(16);
        for (const starter of starters) expect(starterHomeTheme(starter), starter).toBe(starter.toLowerCase());
        expect(STARTER_HOME_THEMES.map(theme => STARTER_HOME_FAMILIES[theme].find(s => starters.has(s))))
            .toEqual(STARTER_HOME_THEMES.map(theme => `${theme[0].toUpperCase()}${theme.slice(1)}`));
    });

    it('leaves every other starter a player can choose on the plain tent and house, with nothing to add', () => {
        const without = CHOOSABLE_STARTER_SPECIES.filter(species => !starterHomeTheme(species));
        expect(without).toEqual(expect.arrayContaining(['Eevee', 'Skitty', 'Vulpix', 'Klefki']));
        for (const species of without) {
            const theme = starterHomeTheme(species);
            expect([homeStructureFor('house', 0, theme).id, homeStructureFor('house', 1, theme).id], species).toEqual(['tent', 'house']);
        }
    });

    it('stands every stage of the fifteen newcomer lines in the plain tent and house (owner 2026-12-22)', () => {
        const newcomers = [...new Set(Object.values(QUIZ_CONFIG.nature_to_newcomer).map(({ species }) => species))];
        expect(newcomers).toHaveLength(15);
        for (const species of newcomers.flatMap(line)) {
            expect(starterTentFor(species), species).toBeUndefined();
            const theme = starterHomeTheme(species);
            expect([homeStructureFor('house', 0, theme).id, homeStructureFor('house', 1, theme).id], species).toEqual(['tent', 'house']);
        }
    });

    it('lists every stage of each line, from its base, as evolutionTargets() walks it', () => {
        for (const theme of STARTER_HOME_THEMES) {
            const family = STARTER_HOME_FAMILIES[theme] as readonly string[];
            // A wrong name would walk to nothing and pass the next check
            // vacuously, so every member must be a species the dex knows.
            for (const species of family.slice(0, -1)) {
                expect(evolutionTargets(species).length, species).toBeGreaterThan(0);
            }
            expect([...new Set(line(family[0]))].sort(), theme).toEqual([...family].sort());
        }
    });

    it('puts no species on two lines', () => {
        const all = STARTER_HOME_THEMES.flatMap(theme => STARTER_HOME_FAMILIES[theme]);
        expect(new Set(all).size).toBe(all.length);
    });

    it('follows the hero through evolution, and gives a stranger nothing', () => {
        expect(starterTentFor('Charizard')).toBe('tent_charmander');
        expect(starterTentFor('Pichu')).toBe('tent_pikachu');
        expect(starterTentFor('Lucario')).toBe('tent_riolu');
        expect(starterTentFor('Eevee')).toBeUndefined();
        expect(starterTentFor(undefined)).toBeUndefined();
    });
});

describe('one tent and one house for every starter in 2D (owner 2026-12-21)', () => {
    /** Every starter a player can choose, every themed line, a hero nobody has added yet, and no hero at all. */
    const heroes = [...CHOOSABLE_STARTER_SPECIES, ...STARTER_HOME_THEMES.map(theme => STARTER_HOME_FAMILIES[theme][0]), 'Madeupmon', undefined];
    /** A CDN with every sheet there ever was, and one with none of the starters' own. */
    const everySheet = () => true;
    const sharedOnly = (sheet: string) => !/^(Tent_|House_Hero_)/.test(sheet);

    it.each(heroes)('draws the regular tent and house for a %s hero, at home and on a visit', species => {
        const theme = starterHomeTheme(species);
        for (const exists of [everySheet, sharedOnly]) {
            for (const [tier, plain] of [[0, 'tent'], [1, 'house'], [4, 'house']] as const) {
                const mine = homeStructureFor('house', tier, theme);
                expect(drawableHouse(mine, exists), `home, tier ${tier}`).toBe(getHouse(plain));
                // A visitor reads the id off the snapshot.
                expect(drawableHouse(houseForTier(sanitizeHouseId(mine.id), tier), exists), `visit, tier ${tier}`).toBe(getHouse(plain));
            }
        }
    });

    it('asks a new starter for no art: no picture is keyed on a starter, and its 3D camp has shipped models', () => {
        expect([...new Set(HOUSES.map(house => house.sheet))].sort())
            .toEqual(['House_Dome.None', 'House_Normal_V2.None', 'House_Tree.None', 'Tent.Flip']);
        const theme = starterHomeTheme('Madeupmon');
        expect(theme).toBeUndefined();
        for (const tier of [0, 1]) {
            const id = houseModelId(homeStructureFor('house', tier, theme).id) as keyof typeof MODEL_REGISTRY;
            expect(MODEL_REGISTRY[id].status, id).toBe('shipped');
        }
    });

    it('keeps a picked dome or hut: those follow the deed, not the starter', () => {
        const pikachu = starterHomeTheme('Pikachu');
        expect(drawableHouse(homeStructureFor('dome', 2, pikachu), everySheet).id).toBe('dome');
        expect(drawableHouse(homeStructureFor('hut', 3, pikachu), everySheet).id).toBe('hut');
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
            Chespin: ['beau-plains', 'forest'],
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

    it('adds one row per theme: the plain tent in everything but its id and name', () => {
        const rows = HOUSES.filter(house => house.id.startsWith('tent_'));
        expect(rows.map(row => row.id)).toEqual(STARTER_HOME_THEMES.map(theme => `tent_${theme}`));
        for (const row of rows) {
            expect(row).toEqual({ ...tent, id: row.id, nameKey: row.nameKey });
            expect(row.art).toEqual(tent.art);
            expect(row.footprint).toEqual(tent.footprint);
            expect(row.style).toBe('tent');
            expect(row.minTier).toBe(0);
            expect(row.awaitingArt).toBeUndefined();
            expect(row.nameKey).toBe(`story.home.house.${row.id}.name`);
            // The pmdHome field is z.string().max(32).
            expect(row.id.length).toBeLessThanOrEqual(32);
        }
        expect(getHouse('tent_charmander')!.sheet).toBe('Tent.Flip');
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

    it('draws the plain tent for a starter\'s tent, whatever sheets the CDN has', () => {
        const themed = getHouse('tent_torchic')!;
        expect(drawableHouse(themed, () => false)).toBe(tent);
        expect(drawableHouse(themed, () => true)).toBe(tent);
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

    it('keeps the missing dome and hut exactly as before', () => {
        for (const id of ['dome', 'hut'] as const) {
            const row = getHouse(id)!;
            expect(row.visual).toBeUndefined();
            expect(drawableHouse(row, () => false)).toBe(row);
        }
        // Only the house, and the hero ids drawn as it (#2474, `hero-house.spec.ts`), carry authored sheets.
        for (const row of HOUSES.filter(candidate => candidate.id !== 'house' && !isHeroHouse(candidate.id))) {
            expect(row.visual).toBeUndefined();
        }
    });
});
