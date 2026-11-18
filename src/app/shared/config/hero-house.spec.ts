import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    HERO_HOUSE_CODES,
    HOUSES,
    drawableHouse,
    getHouse,
    heroHouseFor,
    heroHouseSheets,
    homeStructureFor,
    houseForTier,
    isHeroHouse,
    isTentFamily,
    sanitizeHouseId,
} from './home/house-registry';
import type { HouseDef, HouseId } from './home/house-registry';
import { STARTER_HOME_FAMILIES, STARTER_HOME_THEMES, starterHomeTheme, starterTerrainFor } from './home/starter-home.config';
import type { StarterHomeTheme } from './home/starter-home.config';
import { CAMP_IDS } from './terrain-registry';
import { houseSheetGeometryValid, houseSheetUsable, resolveHouseVisual } from '../../features/home/lib/house-visual';
import { sheetFrameName } from '../lib/rendering/sheet-manifest';
import type { SheetEntry } from '../lib/rendering/sheet-manifest';
import STAGED_ENTRIES from '../../../../docs/art/themed-house-2474/staging/objects/manifest-entries.json';
import ACCEPTANCE from '../../../../docs/art/themed-house-2474/accepted/acceptance.json';

/**
 * The themed tier-1 houses (ticket #2474): sixteen hero-starter designs, the
 * owner's primary architecture (2026-10-15), accepted 2026-11-10. The hero
 * picks the design, the partner picked the ground, and the saved ground and
 * pick are only ever read.
 */

const COMPATIBILITY = JSON.parse(readFileSync(
    resolve(process.cwd(), 'docs/art/themed-house-2020/compatibility.json'), 'utf8',
)) as { identifier_proposal: { hero_codes: Record<string, string>; max_length: number } };

const house = getHouse('house')!;
const legacy = house.visual!.legacy;

function species(theme: StarterHomeTheme): string {
    return `${theme[0].toUpperCase()}${theme.slice(1)}`;
}

/** A manifest entry on the accepted 448×336 grid, as the pipeline writes it. */
function entry(key: string, patch: Partial<SheetEntry> = {}): SheetEntry {
    return {
        key, name: key.split('.')[0], suffix: key.split('.')[1], image: `${key}.png`, json: `${key}.json`,
        width: 448, height: 336, rows: 3, frames_per_row: 4, frame_width: 112, frame_height: 112,
        row_directions: ['closed', 'ajar', 'open'], flip_hint: false, ...patch,
    } as SheetEntry;
}

/** What the plot asks (`drawableOnCdn`), against a manifest of these entries; `asked` logs each key. */
function onCdn(def: HouseDef, entries: SheetEntry[], asked: string[] = []): HouseDef {
    const byKey = new Map(entries.map(row => [row.key, row]));
    return drawableHouse(def, sheet => houseSheetUsable(def, sheet, key => {
        asked.push(key);
        return byKey.get(key);
    }));
}

describe('hero houses — the catalog (#2474)', () => {
    it('is the first child\'s hero code table, exactly, and every id fits the wire', () => {
        expect(HERO_HOUSE_CODES).toEqual(COMPATIBILITY.identifier_proposal.hero_codes);
        expect(Object.keys(HERO_HOUSE_CODES)).toEqual(STARTER_HOME_THEMES);
        const codes = Object.values(HERO_HOUSE_CODES);
        expect(new Set(codes).size).toBe(16);
        for (const theme of STARTER_HOME_THEMES) {
            const id = heroHouseFor(theme).id;
            expect(id).toBe(`h1s${HERO_HOUSE_CODES[theme]}`);
            expect(id).toMatch(/^h1s(0[1-9]|1[0-6])$/);
            // The proposal's bound, and the pmdHome / HomeStructureSchema bound.
            expect(id.length).toBeLessThanOrEqual(COMPATIBILITY.identifier_proposal.max_length);
            expect(id.length).toBeLessThanOrEqual(32);
        }
        expect(heroHouseFor('charmander').id).toBe('h1s02');
        expect(heroHouseFor('phanpy').id).toBe('h1s16');
    });

    it('adds one row per theme, in the table\'s order, after every other structure', () => {
        const rows = HOUSES.filter(row => isHeroHouse(row.id));
        expect(rows.map(row => row.id)).toEqual(STARTER_HOME_THEMES.map(theme => `h1s${HERO_HOUSE_CODES[theme]}`));
        expect(HOUSES.slice(-16)).toEqual(rows);
        expect(new Set(HOUSES.map(row => row.id)).size).toBe(HOUSES.length);
        expect(heroHouseSheets()).toEqual(rows.map(row => row.sheet));
    });

    it.each(STARTER_HOME_THEMES)('keeps the %s house on the plain house\'s box, footprint, tier, interior and grid', theme => {
        const row = heroHouseFor(theme);
        expect(row).toMatchObject({
            sheet: `House_Hero_${species(theme)}_V1.None`,
            art: { w: 112, h: 112 }, footprint: { w: 5, h: 3 },
            minTier: 1, style: 'house', nameKey: `story.home.house.hero_${theme}.name`,
        });
        expect(row.awaitingArt).toBeUndefined();
        expect(row.visual).toEqual({
            day: row.sheet,
            night: `House_Hero_${species(theme)}_V1.Night`,
            geometry: house.visual!.geometry,
            doorRows: house.visual!.doorRows,
            flickerColumns: house.visual!.flickerColumns,
            legacy: house,
        });
        // Copies, never the plain house's own objects.
        expect(row.art).not.toBe(house.art);
        expect(row.footprint).not.toBe(house.footprint);
        expect(row.visual!.geometry).not.toBe(house.visual!.geometry);
        expect(row.visual!.legacy).toBe(house);
        expect(isTentFamily(row.id)).toBe(false);
    });

    it('leaves the plain house, its legacy painting, the tents, the dome and the hut as they were', () => {
        expect(house).toMatchObject({ id: 'house', sheet: 'House_Normal_V2.None', minTier: 1 });
        expect(legacy).toMatchObject({ id: 'house', sheet: 'House_Normal.None' });
        expect(legacy.visual).toBeUndefined();
        // Their art landed on 2026-11-18 (`house-doorway.spec.ts`), and neither is a hero house.
        expect(getHouse('dome')).toMatchObject({ minTier: 2, style: 'dome', sheet: 'House_Dome.None' });
        expect(getHouse('hut')).toMatchObject({ minTier: 3, style: 'hut', sheet: 'House_Tree.None' });
        for (const id of ['house', 'tent', 'dome', 'hut', 'tent_mudkip'] as const) expect(isHeroHouse(id)).toBe(false);
    });
});

describe('hero houses — the staged art (docs/art/themed-house-2474)', () => {
    const staged = STAGED_ENTRIES as SheetEntry[];
    const stagedDir = resolve(process.cwd(), 'docs/art/themed-house-2474/staging/objects');

    it('stages exactly the 32 sheets the catalog names, each on the grid the runtime trusts', () => {
        const named = HOUSES.filter(row => isHeroHouse(row.id)).flatMap(row => [row.visual!.day, row.visual!.night]);
        expect(staged.map(row => row.key).sort()).toEqual([...named].sort());
        for (const row of HOUSES.filter(candidate => isHeroHouse(candidate.id))) {
            for (const key of [row.visual!.day, row.visual!.night]) {
                expect(houseSheetGeometryValid(staged.find(entry => entry.key === key), row.visual!, key), key).toBe(true);
            }
        }
        expect(ACCEPTANCE.cdnKeys).toHaveLength(64);
        expect(ACCEPTANCE.manifestEntries).toEqual(staged);
    });

    it.each(STAGED_ENTRIES.map(row => row.key))('%s: its atlas names every cell the renderer asks for, at 112²', key => {
        const atlas = JSON.parse(readFileSync(resolve(stagedDir, `${key}.json`), 'utf8')) as {
            frames: Record<string, { frame: { w: number; h: number } }>; meta: { image: string; size: { w: number; h: number } };
        };
        expect(atlas.meta).toMatchObject({ image: `${key}.png`, size: { w: 448, h: 336 } });
        const names = [0, 1, 2].flatMap(row => [0, 1, 2, 3].map(col => sheetFrameName(key, row, col)));
        expect(Object.keys(atlas.frames).sort()).toEqual(names.sort());
        for (const name of names) expect(atlas.frames[name].frame).toMatchObject({ w: 112, h: 112 });
    });

    it('records all sixteen accepted designs, every one passing the sheet contract', () => {
        const designs = ACCEPTANCE.designs as Record<string, { checks: Record<string, boolean> }>;
        expect(Object.keys(designs).sort()).toEqual([...STARTER_HOME_THEMES].sort());
        for (const [theme, design] of Object.entries(designs)) {
            expect(Object.values(design.checks).every(Boolean), theme).toBe(true);
        }
    });
});

describe('homeStructureFor — the hero picks the design, at home and on the wire', () => {
    const lines = Object.entries(STARTER_HOME_FAMILIES) as [StarterHomeTheme, readonly string[]][];

    it.each(lines)('stands the %s house for every stage of its line, through evolution', (theme, members) => {
        for (const member of members) {
            const heroTheme = starterHomeTheme(member);
            expect(heroTheme).toBe(theme);
            expect(homeStructureFor('house', 1, heroTheme).id).toBe(`h1s${HERO_HOUSE_CODES[theme]}`);
            expect(homeStructureFor('house', 0, heroTheme).id).toBe(`tent_${theme}`);
        }
    });

    it('stands the plain house and the plain tent for no hero, a nonstarter or an unknown species', () => {
        for (const hero of [undefined, 'Eevee', 'Bidoof', 'Nonesuch']) {
            const theme = starterHomeTheme(hero);
            expect(theme).toBeUndefined();
            expect(homeStructureFor('house', 0, theme)).toBe(getHouse('tent'));
            for (const tier of [1, 2, 3, 4]) expect(homeStructureFor('house', tier, theme)).toBe(house);
        }
    });

    it('walks tiers 0-4: the tent at the campsite, the hero house from the deed on', () => {
        expect([0, 1, 2, 3, 4].map(tier => homeStructureFor('house', tier, 'torchic').id))
            .toEqual(['tent_torchic', 'h1s09', 'h1s09', 'h1s09', 'h1s09']);
        // A negative or fractional tier is still a clamp, never a throw.
        expect(homeStructureFor('house', -1, 'torchic').id).toBe('tent_torchic');
    });

    it('keeps an explicit dome or hut at its permitted tiers, and the hero house below them', () => {
        expect([0, 1, 2, 3, 4].map(tier => homeStructureFor('dome', tier, 'piplup').id))
            .toEqual(['tent_piplup', 'h1s13', 'dome', 'dome', 'dome']);
        expect([0, 1, 2, 3, 4].map(tier => homeStructureFor('hut', tier, 'piplup').id))
            .toEqual(['tent_piplup', 'h1s13', 'h1s13', 'hut', 'hut']);
        // …with no hero at all, the plain house below them.
        expect(homeStructureFor('hut', 2).id).toBe('house');
        expect(homeStructureFor('dome', 3).id).toBe('dome');
    });

    it('turns any tent in the pick into the hero house from the deed on', () => {
        expect(homeStructureFor('tent', 1, 'shinx').id).toBe('h1s14');
        expect(homeStructureFor('tent_mudkip', 2, 'shinx').id).toBe('h1s14');
    });

    it('reads a hero house stored in the pick as the house: the design is the hero\'s, not the save\'s', () => {
        expect(homeStructureFor('h1s01', 1, 'riolu').id).toBe('h1s15');
        expect(homeStructureFor('h1s01', 1).id).toBe('house');
        expect(homeStructureFor('h1s01', 0, 'riolu').id).toBe('tent_riolu');
    });

    it('degrades an unknown id through sanitizeHouseId to the house, and so to the hero\'s', () => {
        for (const raw of ['h1s99', 'h1s00', 'h1z01h00', '../House', '', 42, null, undefined]) {
            const id = sanitizeHouseId(raw);
            expect(id).toBe('house');
            expect(homeStructureFor(id, 1, 'cyndaquil').id).toBe('h1s06');
            expect(homeStructureFor(id, 0, 'cyndaquil').id).toBe('tent_cyndaquil');
        }
    });

    it('never reads the ground: a hero and a partner from different lines', () => {
        // A Charmander hero with a Pikachu partner: the partner's camp under the hero's house.
        const ground = starterTerrainFor('Pikachu');
        expect(ground).toBeDefined();
        expect(CAMP_IDS).toContain(ground);
        expect(starterHomeTheme('Pikachu')).toBe('pikachu');
        expect(homeStructureFor('house', 1, starterHomeTheme('Charmander')).id).toBe('h1s02');
    });
});

describe('a visitor draws the host\'s id — houseForTier on the snapshot', () => {
    it.each(STARTER_HOME_THEMES)('stands the host\'s %s house from tier 1 with no cast of its own', theme => {
        const id = heroHouseFor(theme).id;
        expect(sanitizeHouseId(id)).toBe(id);
        for (const tier of [1, 2, 3, 4]) expect(houseForTier(id, tier)).toBe(heroHouseFor(theme));
        // Never published at tier 0, and drawn as a tent if it ever were.
        expect(houseForTier(id, 0)).toBe(getHouse('tent'));
    });

    it('an older build, with no hero rows, draws the plain house (and the tent at tier 0)', () => {
        const olderSanitize = (value: unknown): HouseId =>
            typeof value === 'string' && getHouse(value) && !isHeroHouse(value) ? (value as HouseId) : 'house';
        for (const theme of STARTER_HOME_THEMES) {
            const id = olderSanitize(heroHouseFor(theme).id);
            expect(id).toBe('house');
            expect(houseForTier(id, 2)).toBe(house);
            expect(houseForTier(id, 0)).toBe(getHouse('tent'));
        }
    });
});

describe('drawableHouse — a hero house the CDN cannot draw is the plain house, geometry unchanged', () => {
    const hero = heroHouseFor('bulbasaur');
    const day = entry('House_Hero_Bulbasaur_V1.None');
    const night = entry('House_Hero_Bulbasaur_V1.Night');
    const plainDay = entry('House_Normal_V2.None');
    const plainNight = entry('House_Normal_V2.Night');
    const legacyEntry = entry('House_Normal.None', { width: 112, height: 112, rows: 1, frames_per_row: 1, row_directions: ['down'] });

    it('draws the design when its day sheet is on the accepted grid', () => {
        expect(onCdn(hero, [day, night, plainDay, legacyEntry])).toBe(hero);
        expect(resolveHouseVisual(hero, key => [day, night].find(row => row.key === key))).toMatchObject({
            day: day.key, night: night.key, flickerColumns: 4,
        });
    });

    it('falls to the plain V2 house, then the legacy painting, asking only for day sheets', () => {
        const asked: string[] = [];
        expect(onCdn(hero, [plainDay, plainNight, legacyEntry], asked)).toBe(house);
        expect(asked).toEqual(['House_Hero_Bulbasaur_V1.None', 'House_Normal_V2.None']);
        expect(asked).not.toContain('House_Hero_Bulbasaur_V1.Night');

        const bare: string[] = [];
        expect(onCdn(hero, [legacyEntry], bare)).toBe(legacy);
        expect(bare).toEqual(['House_Hero_Bulbasaur_V1.None', 'House_Normal_V2.None']);
        // Nothing at all: still the legacy definition; the scene's missing-sheet rule decides.
        expect(onCdn(hero, [])).toBe(legacy);
    });

    it('never activates a night sheet without its day: night only is the plain house', () => {
        const drawn = onCdn(hero, [night, plainDay, plainNight]);
        expect(drawn).toBe(house);
        expect(resolveHouseVisual(drawn, key => [night, plainDay, plainNight].find(row => row.key === key))?.day)
            .toBe('House_Normal_V2.None');
    });

    it('draws the design by day only when its night sheet is missing or off the grid', () => {
        for (const entries of [[day], [day, entry(night.key, { frames_per_row: 3, width: 336 })]]) {
            const drawn = onCdn(hero, entries);
            expect(drawn).toBe(hero);
            expect(resolveHouseVisual(drawn, key => entries.find(row => row.key === key))?.night).toBeNull();
        }
    });

    it('refuses a day sheet re-cut off the accepted grid', () => {
        for (const patch of [{ width: 112, height: 112, rows: 1, frames_per_row: 1 }, { row_directions: ['down', 'left', 'up'] }]) {
            expect(onCdn(hero, [entry(day.key, patch as Partial<SheetEntry>), plainDay])).toBe(house);
        }
    });

    it.each(STARTER_HOME_THEMES)('keeps the %s house\'s box and footprint on every step of the chain', theme => {
        const row = heroHouseFor(theme);
        for (const drawn of [onCdn(row, [entry(row.sheet)]), onCdn(row, [plainDay]), onCdn(row, [])]) {
            expect(drawn.art).toEqual({ w: 112, h: 112 });
            expect(drawn.footprint).toEqual({ w: 5, h: 3 });
            expect(drawn.minTier).toBe(1);
            expect(drawn.style).toBe('house');
        }
    });
});
