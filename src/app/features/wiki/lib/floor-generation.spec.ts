import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DungeonGenerator } from '../../dungeon/lib/dungeon-generator/dungeon-generator';
import { floorGenerationProfile, monsterHouseChances } from '../../dungeon/lib/dungeon-generator/floor-generation-profile';
import { tutorialFloorProperties } from '../../dungeon/lib/tutorial/tutorial-floor';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../shared/config/dungeon-registry';
import { FloorLayout, HiddenStairsType, TerrainType } from '../../../shared/lib/floor-generator/enums';
import { FloorProperties } from '../../../shared/lib/floor-generator/key_types';
import type { GenerationStep } from '../../../shared/types/dungeon-generation';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { WIKI_SECTIONS } from '../wiki.content';
import {
    DUNGEON_FLOOR_ROWS,
    dungeonFloorCell,
    hasOwnMonsterHouseChances,
    FLOOR_GENERATION_ROWS,
    FLOOR_GENERATION_SECTION_ID,
    FLOOR_GENERATION_TEXT,
    NAMED_LAYOUTS,
    arrivalEnemyCount,
    buriedItemCount,
    floorGenerationBandFor,
    floorGenerationBands,
    floorItemCount,
    floorGenerationNotes,
    floorGenerationView,
    lakeCount,
    monsterHouseChance,
    monsterHouseTrapMax,
    randRangeSpan,
    resolveWikiText,
    riverShares,
    roomCount,
    trapCount,
    type CountRange,
    type WikiText,
} from './floor-generation';

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis, as i18n-keys.spec.ts does. The suite runs
// from the app root, or from the superproject's (as en-pack.ts allows).
const CWD = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
const ROOT = [CWD, join(CWD, 'apps/pmd-online')].find(dir => existsSync(join(dir, 'public/i18n/en.json'))) ?? CWD;
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');

interface Pack { [key: string]: Pack | string }
const PACKS: Record<'en' | 'es' | 'ja', Pack> = {
    en: JSON.parse(source('public/i18n/en.json')) as Pack,
    es: JSON.parse(source('public/i18n/es.json')) as Pack,
    ja: JSON.parse(source('public/i18n/ja.json')) as Pack,
};

/** A pack's string with every hole filled; throws on a missing key or an unfilled hole. */
function packTranslate(pack: Pack) {
    return (key: string, params: Readonly<Record<string, string | number>>): string => {
        let node: Pack | string | undefined = pack;
        for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
        if (typeof node !== 'string') throw new Error(`no string at ${key}`);
        return node.replace(/\{\{\s*(\w+)\s*\}\}/g, (hole, name: string) => {
            if (!Object.hasOwn(params, name)) throw new Error(`${key}: no value for ${hole}`);
            return String(params[name]);
        });
    };
}

const BANDS = floorGenerationBands();

/** Every keyed line the page can show: every row's label and cells, and every word around the table. */
function everyText(): WikiText[] {
    const copy = FLOOR_GENERATION_TEXT;
    const dungeon = { key: 'dungeon.name.tiny-woods', fallback: 'Tiny Woods' };
    return [
        ...FLOOR_GENERATION_ROWS.flatMap(row => [row.label, ...BANDS.flatMap(band => row.cell(band))]),
        copy.intro, copy.caption, copy.settingHeading, copy.notesHeading, ...copy.notes,
        ...floorGenerationNotes([{ ...BANDS[0], profile: { ...BANDS[0].profile, floor: { ...BANDS[0].profile.floor, fixed_room_id: 0 } } }]),
        copy.lineageHeading, copy.lineage, copy.lineageLink, copy.creditsLink, copy.dungeonHeading, copy.pageLink,
        ...BANDS.map(copy.bandHeading),
        copy.dungeonIntro(dungeon, 3, BANDS[0]), copy.dungeonCaption(dungeon, 3), copy.dungeonHouses,
        ...DUNGEON_REGISTRY.flatMap(def => DUNGEON_FLOOR_ROWS.flatMap(row => row.dungeonCell?.(def) ?? [])),
    ];
}

describe('floorGenerationProfile is what the generator runs on', () => {
    const lastStep = (steps: GenerationStep[]) => steps[steps.length - 1];
    const tilesOf = (config: Parameters<typeof DungeonGenerator.generateDungeonSync>[0]) =>
        lastStep(DungeonGenerator.generateDungeonSync({ storeAllSteps: false, ...config }).generationSteps).dungeon_data.list_tiles;

    it('a floor built for a dungeon level is the floor its profile builds, in every band and with hidden stairs', () => {
        for (const band of BANDS) {
            for (const seed of [11, 4242]) {
                for (const hiddenStairs of [false, true]) {
                    const viaLevel = tilesOf({ seed, hiddenStairs, dungeonLevel: band.minDl });
                    const viaProfile = tilesOf({
                        seed,
                        floorProperties: {
                            ...floorGenerationProfile(band.minDl).floor,
                            hidden_stairs_type: hiddenStairs ? HiddenStairsType.HIDDEN_STAIRS_SECRET_ROOM : HiddenStairsType.HIDDEN_STAIRS_NONE,
                        },
                    });
                    expect(viaLevel, `DL ${band.minDl} seed ${seed}`).toEqual(viaProfile);
                }
            }
        }
    });

    it('carries every field of FloorProperties and every field dungeon.ts reads from a floor', () => {
        const fields = Object.keys(floorGenerationProfile(20).floor).sort();
        for (const field of Object.keys(new FloorProperties())) expect(fields, field).toContain(field);
        const generator = source('src/app/shared/lib/floor-generator/dungeon.ts');
        const read = new Set([...generator.matchAll(/\bfloor_?[pP]rops\.(\w+)/g)].map(match => match[1]));
        expect(read.size).toBeGreaterThan(10);
        for (const field of read) expect(fields, `dungeon.ts reads floor_props.${field}`).toContain(field);
        // Never undefined: a field the profile names it sets.
        for (const [field, value] of Object.entries(floorGenerationProfile(20).floor)) expect(value, field).not.toBeUndefined();
    });

    it('free roam (no dungeon level) runs on the defaults alone', () => {
        const free = floorGenerationProfile().floor;
        expect(free.layout).toBe(FloorLayout.LAYOUT_LARGE);
        expect(free.item_density).toBe(5);
        expect(free.trap_density).toBe(5);
        expect(free.enemy_density).toBe(4);
        expect(tilesOf({ seed: 7 })).toEqual(tilesOf({ seed: 7, floorProperties: free }));
    });

    it('hands out a fresh object every call, so a floor cannot change the next one', () => {
        const a = floorGenerationProfile(3);
        a.floor.room_flags.f_room_imperfections = false;
        expect(floorGenerationProfile(3).floor.room_flags.f_room_imperfections).toBe(true);
    });
});

describe('the bands', () => {
    it('cover every dungeon level from 1 to the cap, in order, each a run of equal profiles', () => {
        expect(BANDS[0].minDl).toBe(1);
        expect(BANDS.at(-1)!.maxDl).toBe(MAX_LEVEL);
        BANDS.forEach((band, i) => {
            if (i > 0) expect(band.minDl).toBe(BANDS[i - 1].maxDl + 1);
            for (let dl = band.minDl; dl <= band.maxDl; dl++) {
                expect(floorGenerationProfile(dl).floor, `DL ${dl}`).toEqual(band.profile.floor);
            }
            if (i > 0) expect(band.profile.floor).not.toEqual(BANDS[i - 1].profile.floor);
        });
    });

    it('place every main-quest dungeon in the band of its dungeon level, once', () => {
        expect(BANDS.flatMap(band => band.dungeons).length).toBe(DUNGEON_REGISTRY.length);
        for (const def of DUNGEON_REGISTRY) {
            const band = floorGenerationBandFor(dungeonLevel(def.index), BANDS);
            expect(band.dungeons, def.id).toContain(def);
        }
    });

    it('name every layout they use', () => {
        for (const band of BANDS) expect(NAMED_LAYOUTS, `DL ${band.minDl}`).toContain(band.profile.floor.layout);
    });

    it('grow deeper, as the section\'s "In short" says: floor size, items and lakes never shrink', () => {
        const section = WIKI_SECTIONS.find(s => s.id === FLOOR_GENERATION_SECTION_ID)!;
        expect(section.inShort![0]).toBe('Deeper dungeons build bigger floors with more items, lakes and rivers.');
        const size = (layout: FloorLayout) => NAMED_LAYOUTS.indexOf(layout);
        BANDS.slice(1).forEach((band, i) => {
            const before = BANDS[i].profile.floor;
            const now = band.profile.floor;
            expect(size(now.layout)).toBeGreaterThanOrEqual(size(before.layout));
            expect(now.item_density).toBeGreaterThanOrEqual(before.item_density);
            expect(lakeCount(now)).toBeGreaterThanOrEqual(lakeCount(before));
            const rivers = (props: typeof now) => riverShares(props).reduce((sum, r) => sum + r.count * r.share, 0);
            expect(rivers(now)).toBeGreaterThanOrEqual(rivers(before));
        });
        expect(size(BANDS.at(-1)!.profile.floor.layout)).toBeGreaterThan(size(BANDS[0].profile.floor.layout));
    });
});

describe('the counts are the generator\'s draws', () => {
    it('RandRange stops one short of its top, as dungeon-mystery\'s does', () => {
        expect(randRangeSpan(2, 5)).toEqual({ min: 2, max: 4 });
        expect(randRangeSpan(5, 2)).toEqual({ min: 2, max: 4 });
        expect(randRangeSpan(3, 3)).toEqual({ min: 3, max: 3 });
    });

    /**
     * Real floors, many seeds per band: every count the page states holds on
     * every floor, and the floors reach both ends of each range, so a range
     * that is too WIDE fails as surely as one that is too narrow.
     */
    const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 7919);

    interface Seen { min: number; max: number }
    const widen = (seen: Seen | undefined, n: number): Seen => ({ min: Math.min(seen?.min ?? n, n), max: Math.max(seen?.max ?? n, n) });

    it.each(BANDS.map(band => [`${band.minDl}–${band.maxDl}`, band] as const))('levels %s', (_, band) => {
        const props = band.profile.floor;
        const seen: Record<'traps' | 'items' | 'buried' | 'wild', Seen | undefined> = { traps: undefined, items: undefined, buried: undefined, wild: undefined };
        let houses = 0;
        let shops = 0;
        let wet = 0;
        for (const seed of SEEDS) {
            // The scene's path: reachability retries and the way-out pass, which
            // moves a trap off the only way to the stairs (every trap counts as
            // blocking here, the strictest case) and never takes one away.
            const steps = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed, dungeonLevel: band.minDl }).result.generationSteps;
            const step = steps[steps.length - 1];
            const status = step.floor_generation_status;
            let traps = 0, items = 0, buried = 0, monsters = 0, secondary = 0;
            const tiles = step.dungeon_data.list_tiles;
            const secondaryAt = (x: number, y: number) => tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_SECONDARY;
            for (let x = 0; x < tiles.length; x++) {
                for (let y = 0; y < tiles[x].length; y++) {
                    const tile = tiles[x][y];
                    // A room feature's island: the 2×2 middle of a moat, flagged special.
                    const island = tile.spawn_or_visibility_flags.f_special_tile &&
                        [secondaryAt(x + 1, y), secondaryAt(x - 1, y), secondaryAt(x, y + 1), secondaryAt(x, y - 1)].filter(Boolean).length >= 2;
                    // A Monster House and an island hold their own; the notes say so.
                    const inHouse = tile.terrain_flags.f_in_monster_house || island;
                    const wall = tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL;
                    // Lakes and rivers replace rock, outside every room; a room feature is inside one.
                    if (tile.terrain_flags.terrain_type === TerrainType.TERRAIN_SECONDARY && tile.room_index === 0xff) secondary++;
                    if (tile.spawn_or_visibility_flags.f_trap && !inHouse) traps++;
                    if (tile.spawn_or_visibility_flags.f_item && wall) buried++;
                    if (tile.spawn_or_visibility_flags.f_item && !wall && !inHouse) items++;
                    if (tile.spawn_or_visibility_flags.f_monster) monsters++;
                }
            }
            // The floor's own traps can fall inside its house (the trap step
            // passes over house tiles), so they are tallied on floors without one.
            if (!status.has_monster_house) seen.traps = widen(seen.traps, traps);
            seen.items = widen(seen.items, items);
            seen.buried = widen(seen.buried, buried);
            seen.wild = widen(seen.wild, Math.min(monsters, BALANCE.maxEnemiesPerFloor));
            if (status.has_monster_house) houses++;
            if (status.has_kecleon_shop) shops++;
            expect(status.has_monster_house && status.has_kecleon_shop, `seed ${seed}: a shop and a house`).toBe(false);
            if (secondary > 0) wet++;
        }
        const stated: Record<keyof typeof seen, CountRange> = {
            traps: trapCount(props),
            items: floorItemCount(props),
            buried: buriedItemCount(props),
            wild: arrivalEnemyCount(props),
        };
        for (const key of Object.keys(stated) as (keyof typeof seen)[]) {
            expect(seen[key], `${key} on DL ${band.minDl}`).toEqual(stated[key]);
        }
        // A 10% and a 5% roll over sixty floors: some shops, few houses, never most.
        // The page's Monster House chance is a ceiling here (a 5% roll can miss sixty times);
        // floor-generation-profile.spec.ts measures the rate. None while every floor skips them.
        if (monsterHouseChance(props) > 0) expect(houses).toBeLessThan(SEEDS.length / 5);
        else expect(houses, 'the page says no Monster House appears').toBe(0);
        if (props.kecleon_shop_chance > 0) expect(shops).toBeGreaterThan(0);
        expect(houses + shops).toBeLessThan(SEEDS.length / 2);
        if (lakeCount(props) === 0) expect(wet, 'a dry band builds no lakes or rivers').toBe(0);
        else expect(wet).toBeGreaterThan(0);
    });

    it('rooms: the density plus 0–2 extra, a negative density exact', () => {
        const base = floorGenerationProfile(20).floor;
        expect(roomCount({ ...base, room_density: 6 })).toEqual({ min: 6, max: 8 });
        expect(roomCount({ ...base, room_density: -3 })).toEqual({ min: 3, max: 3 });
    });

    it('river shares are the weighted table\'s, and a dry floor tries none', () => {
        const base = floorGenerationProfile(60).floor;
        expect(riverShares({ ...base, secondary_terrain_river_attempts: [0, 0, 0, 1] })).toEqual([
            { count: 0, share: 0.75 },
            { count: 1, share: 0.25 },
        ]);
        expect(riverShares({ ...base, secondary_terrain_density: 0 })).toEqual([{ count: 0, share: 1 }]);
        for (const band of BANDS) expect(riverShares(band.profile.floor).reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(1);
    });
});

describe('the notes say what the code does', () => {
    it('Monster Houses: the setting where the generator builds them, and "none yet" where every floor skips them', () => {
        const base = floorGenerationProfile(20).floor;
        expect(monsterHouseChance({ ...base, fixed_room_id: 1 })).toBe(0);
        expect(monsterHouseChance({ ...base, fixed_room_id: 0 })).toBe(base.monster_house_chance);
        const keys = (props: typeof base) => floorGenerationNotes([{ ...BANDS[0], profile: { ...BANDS[0].profile, floor: props } }]).map(note => note.key);
        expect(keys({ ...base, fixed_room_id: 1 })).toContain('story.wiki.floorGeneration.note.monsterHouseSkipped');
        expect(keys({ ...base, fixed_room_id: 1 })).not.toContain('story.wiki.floorGeneration.note.shopFirst');
        expect(keys({ ...base, fixed_room_id: 0 })).toContain('story.wiki.floorGeneration.note.shopFirst');
        expect(keys({ ...base, fixed_room_id: 0 })).not.toContain('story.wiki.floorGeneration.note.monsterHouseSkipped');
        // A fixed_room_id-0 floor really builds them: the other half of the claim.
        let houses = 0;
        for (let i = 0; i < 40; i++) {
            const steps = DungeonGenerator.generateDungeonSync({ storeAllSteps: false, seed: 500 + i * 131, floorProperties: { ...base, fixed_room_id: 0 } }).generationSteps;
            if (steps[steps.length - 1].floor_generation_status.has_monster_house) houses++;
        }
        expect(houses).toBeGreaterThan(0);
    });

    it('the tutorial floor is small, with no traps, shops, Monster Houses, lakes or hidden stairs', () => {
        const tutorial = tutorialFloorProperties();
        expect(tutorial.layout).toBe(FloorLayout.LAYOUT_SMALL);
        expect(tutorial.trap_density).toBe(0);
        expect(tutorial.kecleon_shop_chance).toBe(0);
        expect(tutorial.monster_house_chance).toBe(0);
        expect(tutorial.secondary_terrain_density).toBe(0);
        expect(tutorial.hidden_stairs_type).toBe(HiddenStairsType.HIDDEN_STAIRS_NONE);
        expect(tutorial.hidden_stairs_spawn_chance).toBe(0);
    });

    it('hidden stairs are never rolled on the floor before a boss, nor on the tutorial', () => {
        const scene = source('src/app/features/dungeon/scenes/dungeon.scene.ts');
        const roll = /const hiddenStairs =([\s\S]*?);/.exec(scene)?.[1] ?? '';
        expect(roll).toContain('!tutorial');
        expect(roll).toContain('!this.run.stairsLeadToBoss(floorNumber)');
        expect(roll).toContain('floorHasHiddenStairs(floorSeed, boosts.hiddenStairs === true)');
        // The run's other boost (doc 88 §8, EX-6d) reaches the generator beside it.
        expect(scene).toContain('kecleonShopBoost: boosts.kecleonShop === true');
    });

    it('the shop is rolled before the house, and a buried item is never picked up (walls are skipped)', () => {
        const generator = source('src/app/shared/lib/floor-generator/dungeon.ts');
        const order = /GenerateKecleonShop\([^)]*\);\s*GenerateMonsterHouse\(/g;
        expect([...generator.matchAll(order)].length).toBeGreaterThan(0);
        expect(/function GenerateMonsterHouse[\s\S]*?if \(statusData\.has_kecleon_shop\) return;/.test(generator)).toBe(true);
        const state = source('src/app/features/dungeon/lib/dungeon-state.ts');
        expect(state).toMatch(/if \(tile\.terrain_flags\.terrain_type !== 0\) \{\s*\/\/ Check for items/);
    });
});

describe('the words', () => {
    it.each(['en', 'es', 'ja'] as const)('every line the page can show reads in %s, every hole filled', lang => {
        const translate = packTranslate(PACKS[lang]);
        for (const text of everyText()) {
            const words = resolveWikiText(text, translate);
            expect(words, text.key).not.toMatch(/\{\{|\}\}/);
            expect(words.length, text.key).toBeGreaterThan(0);
        }
    });

    it('states counts as players read them', () => {
        const en = packTranslate(PACKS.en);
        const words = (id: string, band = BANDS[0]) =>
            FLOOR_GENERATION_ROWS.find(row => row.id === id)!.cell(band).map(line => resolveWikiText(line, en)).join(' / ');
        const first = BANDS[0].profile.floor;
        const traps = trapCount(first);
        expect(words('traps')).toBe(traps.min === traps.max ? `${traps.min}` : `${traps.min}–${traps.max}`);
        expect(words('monsterHouse')).toBe(monsterHouseChance(first) > 0
            ? `${first.monster_house_chance}% chance`
            : first.monster_house_chance > 0 ? `None yet (set to ${first.monster_house_chance}%)` : 'Never');
        // A Monster House's own traps, by band (generator 21, player report
        // 2026-12-19): none below DL 12, then 1, then 2 from DL 15.
        expect(BANDS.map(band => words('houseTraps', band))).toEqual(BANDS.map(band =>
            band.maxDl < 12 ? 'None' : band.minDl < 15 ? 'Up to 1' : 'Up to 2'));
        expect(BANDS.map(band => monsterHouseTrapMax(band.profile.floor))).toEqual(BANDS.map(band =>
            Math.min(BALANCE.floorHazardsByDL.find(row => band.minDl <= row.maxDL)!.houseTrapMax, monsterHouseChance(band.profile.floor) > 0 ? 7 : 0)));
        expect(words('wonderTile')).toBe(`${Math.round(BALANCE.wonderTileFloorChance * 1000) / 10}% chance`);
        expect(words('hiddenStairs')).toBe(`${Math.round(BALANCE.hiddenStairsChance * 1000) / 10}% chance`);
        expect(words('dungeons')).toMatch(/^Tiny Woods to .+ \(\d+ dungeons\)$/);
    });

    it.each(['en', 'es', 'ja'] as const)('the reader\'s view in %s is a square table of the rows, a cell of several lines joined', lang => {
        const translate = packTranslate(PACKS[lang]);
        const view = floorGenerationView(translate, BANDS);
        expect(view.table.headings).toHaveLength(BANDS.length + 1);
        expect(view.table.rows).toHaveLength(FLOOR_GENERATION_ROWS.length);
        const separator = translate('story.wiki.floorGeneration.listSeparator', {});
        view.table.rows.forEach((row, r) => {
            expect(row).toHaveLength(BANDS.length + 1);
            BANDS.forEach((band, b) => expect(row[b + 1]).toBe(FLOOR_GENERATION_ROWS[r].cell(band).map(line => resolveWikiText(line, translate)).join(separator)));
        });
        expect(view.notes).toEqual(floorGenerationNotes(BANDS).map(note => resolveWikiText(note, translate)));
    });

    it("a dungeon page prints that dungeon's own Monster House chances, floor by floor", () => {
        const en = packTranslate(PACKS.en);
        const cell = (rowId: string, id: string) => {
            const def = DUNGEON_REGISTRY.find(d => d.id === id)!;
            const row = DUNGEON_FLOOR_ROWS.find(r => r.id === rowId)!;
            return dungeonFloorCell(row, def, floorGenerationBandFor(dungeonLevel(def.index), BANDS)).map(line => resolveWikiText(line, en));
        };
        expect(cell('monsterHouse', 'surrounded-sea')).toEqual(['0% on floors 1–2', '5% on floors 3–10']);
        expect(cell('monsterHouse', 'spacial-rift').at(-1)).toBe('40% on floor 23');
        expect(cell('monsterHouse', 'temporal-tower')).toEqual(['5% chance']);
        expect(cell('monsterHouse', 'foggy-forest')).toEqual(['Never']);
        expect(cell('houseTraps', 'foggy-forest')).toEqual(['None']);
        expect(cell('houseTraps', 'spacial-rift')).toEqual(['Up to 2']);
        expect(cell('monsterHouse', 'sky-tower')).toEqual(['5% chance']);
        expect(cell('monsterHouse', 'tiny-woods')).toEqual(['Never']);
        expect(cell('shop', 'spacial-rift')).toEqual(['10% chance']);
        // Every floor of every dungeon is on its page once, at the profile's number.
        for (const def of DUNGEON_REGISTRY) {
            const row = DUNGEON_FLOOR_ROWS.find(r => r.id === 'monsterHouse')!;
            const lines = row.dungeonCell!(def);
            const chances = monsterHouseChances(def);
            if (lines.length === 1) expect(new Set(chances).size, def.id).toBe(1);
            else {
                const printed = lines.flatMap(({ params }) => {
                    const from = Number(params!['floor'] ?? params!['min']);
                    const to = Number(params!['floor'] ?? params!['max']);
                    return Array.from({ length: to - from + 1 }, () => Number(params!['percent']));
                });
                expect(printed, def.id).toEqual(chances);
            }
        }
    });

    it("a band says how far its dungeons' own chances run, where it has any", () => {
        const en = packTranslate(PACKS.en);
        const row = FLOOR_GENERATION_ROWS.find(r => r.id === 'monsterHouse')!;
        for (const band of BANDS) {
            const lines = row.cell(band).map(line => resolveWikiText(line, en));
            const own = band.dungeons.filter(hasOwnMonsterHouseChances);
            expect(lines, `DL ${band.minDl}`).toHaveLength(own.length > 0 ? 2 : 1);
            if (own.length === 0) continue;
            const chances = own.flatMap(monsterHouseChances);
            const [min, max] = [Math.min(...chances), Math.max(...chances)];
            expect(lines[1]).toBe(`Own chances (${own.length} of these dungeons): ${min === max ? min : `${min}–${max}`}%`);
        }
        expect(floorGenerationNotes(BANDS).map(note => note.key)).toContain('story.wiki.floorGeneration.note.houseOwn');
    });

    it('a dungeon page shows every row but the band\'s dungeon list', () => {
        expect(DUNGEON_FLOOR_ROWS.map(row => row.id)).toEqual(FLOOR_GENERATION_ROWS.map(row => row.id).filter(id => id !== 'dungeons'));
    });
});
