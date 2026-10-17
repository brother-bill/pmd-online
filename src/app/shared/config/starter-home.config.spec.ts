import { describe, expect, it } from 'vitest';
import { QUIZ_CONFIG } from '../../core/scenes/personality-quiz/game-config';
import { evolutionTargets } from '../lib/dungeon/progression/evolution';
import {
    HOUSES,
    drawableHouse,
    getHouse,
    houseForTier,
    isTentFamily,
    sanitizeHouseId,
    starterTentFor,
    starterTentSheets,
} from './house-registry';
import { STARTER_HOME_FAMILIES, STARTER_HOME_THEMES, starterHomeTheme, starterTerrainFor } from './starter-home.config';
import { PARTNER_CANDIDATES } from './partner-registry';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from './friend-areas.config';
import { HOME_ZONE_IDS } from './terrain-registry';
import { friendAreaFor } from '../lib/zone/friend-area';
import { getPMDSpecies } from '../lib/pokemon-data/pmd-species-adapter';

/** Every species `species` can ever become, itself included. */
function line(species: string): string[] {
    const out = [species];
    for (const { toSpecies } of evolutionTargets(species)) out.push(...line(toSpecies));
    return out;
}

describe('starter-home.config — one tent per starter line (#1583, part 4)', () => {
    it('has a theme for every starter the quiz can give, and no other', () => {
        // Only the first species of each nature's pair is ever handed out.
        const starters = new Set(
            Object.values(QUIZ_CONFIG.nature_to_pokemon).map(pair => pair[0]),
        );
        expect(starters.size).toBe(16);
        for (const starter of starters) expect(starterHomeTheme(starter), starter).toBe(starter.toLowerCase());
        expect(STARTER_HOME_THEMES.map(theme => STARTER_HOME_FAMILIES[theme].find(s => starters.has(s))))
            .toEqual(STARTER_HOME_THEMES.map(theme => `${theme[0].toUpperCase()}${theme.slice(1)}`));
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

describe('starterTerrainFor — the ground follows the partner (owner 2026-10-13)', () => {
    it('places every partner the pick can hand out on its own friend area', () => {
        const table = Object.fromEntries(PARTNER_CANDIDATES.map(species => [species, starterTerrainFor(species)]));
        expect(table).toEqual({
            Bulbasaur: 'beau-plains',
            Charmander: 'mt-cleft',
            Squirtle: 'turtleshell-pond',
            Pikachu: 'energetic-forest',
            Vulpix: 'darkness-ridge',
            Meowth: 'energetic-forest',
            Psyduck: 'turtleshell-pond',
            Machop: 'mt-discipline',
            Cubone: 'mt-deepgreen',
            Eevee: 'transform-forest',
            Chikorita: 'beau-plains',
            Cyndaquil: 'scorched-plains',
            Totodile: 'rub-a-dub-river',
            Treecko: 'overgrown-forest',
            Torchic: 'scorched-plains',
            Mudkip: 'peanut-swamp',
            Skitty: 'energetic-forest',
            Turtwig: 'beau-plains',
            Chimchar: 'scorched-plains',
            Piplup: 'turtleshell-pond',
            Munchlax: 'energetic-forest',
            Riolu: 'mt-discipline',
            Shinx: 'energetic-forest',
            Phanpy: 'safari',
            Snivy: 'beau-plains',
            Tepig: 'scorched-plains',
            Oshawott: 'turtleshell-pond',
            Axew: 'dragon-cave',
            Fennekin: 'scorched-plains',
            Froakie: 'turtleshell-pond',
        });
    });

    it('never grants a partner a ground with no home map, the spring or the old forest camp', () => {
        for (const species of PARTNER_CANDIDATES) {
            const zone = starterTerrainFor(species);
            expect(HOME_ZONE_IDS as readonly string[], species).toContain(zone);
            expect(zone, species).not.toBe('spring');
            expect(zone, species).not.toBe('forest');
        }
    });

    it('reads the partner\'s OWN row and type, never an ancestor\'s', () => {
        // Leafeon has no RT row; its ancestor Eevee does (Transform Forest),
        // which is where `friendAreaFor()`'s walk takes it. The ground goes
        // by Leafeon's own Grass type instead.
        expect(RT_FRIEND_AREA_BY_SPECIES['Leafeon']).toBeUndefined();
        expect(RT_FRIEND_AREA_BY_SPECIES['Eevee']).toBe('transform-forest');
        expect(friendAreaFor('Leafeon')).toBe('transform-forest');
        expect(starterTerrainFor('Leafeon')).toBe(TYPE_FALLBACK_ZONE.Grass);
        expect(starterTerrainFor('Leafeon')).toBe('beau-plains');
    });

    it.each([
        ['Cryogonal', 'Ice', 'frigid-cavern'],
        ['Trubbish', 'Poison', 'poison-swamp'],
        ['Rookidee', 'Flying', 'flyaway-forest'],
        ['Munna', 'Psychic', 'sky-blue-plains'],
        ['Roggenrola', 'Rock', 'boulder-cave'],
        ['Klink', 'Steel', 'magnetic-quarry'],
        ['Milcery', 'Fairy', 'sky-blue-plains'],
    ] as const)('uses %s own primary %s type for its authored %s fallback', (species, primary, zone) => {
        expect(RT_FRIEND_AREA_BY_SPECIES[species], species).toBeUndefined();
        expect(getPMDSpecies(species)?.types[0], species).toBe(primary);
        expect(TYPE_FALLBACK_ZONE[primary]).toBe(zone);
        expect(HOME_ZONE_IDS as readonly string[]).toContain(zone);
        expect(starterTerrainFor(species)).toBe(zone);
    });

    it('supports Snorunt\'s exact RT row now that Frigid Cavern has a native home', () => {
        expect(RT_FRIEND_AREA_BY_SPECIES['Snorunt']).toBe('frigid-cavern');
        expect(starterTerrainFor('Snorunt')).toBe('frigid-cavern');
    });

    it('has an authored home for every normal primary-type fallback', () => {
        // These dex sentinels are not normal species primary types. The
        // finite six-map completion does not expand all 69 friend areas.
        for (const [type, zone] of Object.entries(TYPE_FALLBACK_ZONE)) {
            if (type === '???' || type === 'Stellar') continue;
            expect(HOME_ZONE_IDS as readonly string[], type).toContain(zone);
        }
    });

    it('puts Articuno on its own RT row, Legendary Island, not the Ice type fallback', () => {
        // Articuno is not a quiz partner, so no shipped team moves. Its own
        // row wins over the Ice fallback, and since the caves-and-islands
        // batch (#2613) that row is an authored home.
        expect(PARTNER_CANDIDATES as readonly string[]).not.toContain('Articuno');
        expect(RT_FRIEND_AREA_BY_SPECIES['Articuno']).toBe('legendary-island');
        expect(TYPE_FALLBACK_ZONE.Ice).toBe('frigid-cavern');
        expect(HOME_ZONE_IDS as readonly string[]).toContain('legendary-island');
        expect(starterTerrainFor('Articuno')).toBe('legendary-island');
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
        for (const row of HOUSES.filter(candidate => candidate.id !== 'house')) expect(row.visual).toBeUndefined();
    });
});
