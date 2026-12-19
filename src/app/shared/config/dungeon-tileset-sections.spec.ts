import {
    DUNGEON_REGISTRY,
    deepSections,
    getDungeonById,
    tilesetForFloor,
    type DungeonDef,
} from './dungeon-registry';
import { DEV_DUNGEON_TILESETS } from '../../features/dev-tools/lib/sprite-viewer/dev-tilesets';

/**
 * Long dungeons change tileset partway down (#7034, Discord "Dungeons need
 * more variance", owner 2026-12-14): every dungeon whose tileset family has a
 * variant no row wears goes onto it at Explorers of Sky's own split, else
 * halfway. `DEV_DUNGEON_TILESETS` is the list of every tileset on the CDN
 * (the sprite viewer's picker); `scripts/validate-dungeon-registry.ts`
 * HEAD-checks the same names against the CDN itself.
 */

/** The PR's list: dungeon → its deeper sections' tilesets, in floor order. */
const SECTIONS: Readonly<Record<string, readonly string[]>> = {
    'mt-thunder': ['MtThunderPeak'],
    'western-cave': ['WesternCave2'],
    'mt-faraway': ['MtFaraway4'],
    'purity-forest': ['PurityForest4', 'PurityForest6', 'PurityForest7'],
    'stormy-sea': ['StormySea2'],
    'wish-cave': ['WishCave2'],
    'quicksand-cave': ['QuicksandPit'],
    'temporal-tower': ['TemporalSpire'],
    'spacial-rift': ['SpacialRift2'],
    'northern-desert': ['NorthernDesert2'],
    'vast-ice-mountain': ['VastIceMountainPeak'],
    'buried-relic-vault': ['BuriedRelic3'],
    'dusk-forest': ['DuskForest2'],
    'deep-dusk-forest': ['DeepDuskForest2'],
    'future-temporal-tower': ['FutureTemporalSpire'],
    'rock-path': ['RockPathRB'],
};

/**
 * Tilesets on the CDN that no row wears, and why. A new tileset on the list
 * fails the sweep below until it is a section here or a line here.
 */
const LEFT_OUT: Readonly<Record<string, string>> = {
    BeachCave: 'no Beach Cave dungeon',
    BrineCave: 'no Brine Cave dungeon',
    LowerBrineCave: 'no Brine Cave dungeon',
    DarkIceMountain: 'no Dark Ice Mountain dungeon',
    DarkIceMountainPeak: 'no Dark Ice Mountain dungeon',
    DrenchedBluff: 'no Drenched Bluff dungeon',
    IcicleForest: 'no Icicle Forest dungeon',
    LapisCave: 'no Lapis Cave dungeon',
    LimestoneCavern: 'the shallower half of Deep Limestone Cavern, not a deeper one',
    MtBristle: 'no Mt. Bristle dungeon',
    MtFreeze: 'no Mt. Freeze dungeon',
    RescueTeamMaze: 'no Rescue Team Maze dungeon',
    WaterfallCave: 'Waterfall Cave, not a variant of Waterfall Pond',
    ZeroIsleEast3: 'no Zero Isle dungeon',
    ZeroIsleEast4: 'no Zero Isle dungeon',
    ZeroIsleSouth1: 'no Zero Isle dungeon',
    ZeroIsleSouth2: 'no Zero Isle dungeon',
};

/** Doc 02 §6: the test tileset and EoS's unused ones stay dev-only. */
const DEV_ONLY = /^Test|Unused/;

const sectioned = (): DungeonDef[] => DUNGEON_REGISTRY.filter(def => def.tilesetSections?.length);

describe('deeper tileset sections (#7034)', () => {
    it('are exactly the PR list', () => {
        const actual = Object.fromEntries(sectioned().map(def => [def.id, def.tilesetSections!.map(s => s.tileset)]));
        expect(actual).toEqual(SECTIONS);
    });

    it("wear only tilesets on the CDN list, none of them a test or unused one", () => {
        const cdn = new Set(DEV_DUNGEON_TILESETS);
        for (const def of sectioned()) {
            for (const { tileset } of def.tilesetSections!) {
                expect(cdn.has(tileset), `${def.id}: ${tileset}`).toBe(true);
                expect(DEV_ONLY.test(tileset), `${def.id}: ${tileset}`).toBe(false);
            }
        }
    });

    it("never wear a tileset another row or section already wears", () => {
        const worn = [
            ...DUNGEON_REGISTRY.map(def => def.tileset),
            ...DUNGEON_REGISTRY.flatMap(def => (def.tilesetSections ?? []).map(s => s.tileset)),
        ];
        expect(new Set(worn).size).toBe(worn.length);
    });

    it('leave no tileset on the CDN list unaccounted for', () => {
        const worn = new Set([
            ...DUNGEON_REGISTRY.map(def => def.tileset),
            ...DUNGEON_REGISTRY.flatMap(def => (def.tilesetSections ?? []).map(s => s.tileset)),
        ]);
        const spare = DEV_DUNGEON_TILESETS.filter(name => !worn.has(name) && !DEV_ONLY.test(name));
        expect([...spare].sort()).toEqual(Object.keys(LEFT_OUT).sort());
    });

    it('start on a regular floor past the first, in floor order', () => {
        for (const def of sectioned()) {
            let last = 1;
            for (const { fromFloor, tileset } of def.tilesetSections!) {
                expect(fromFloor, `${def.id}: ${tileset}`).toBeGreaterThan(last);
                expect(fromFloor, `${def.id}: ${tileset}`).toBeLessThanOrEqual(def.floors);
                last = fromFloor;
            }
        }
    });

    it("start at Explorers of Sky's own split where it has one, scaled to the dungeon's length", () => {
        // Quicksand Cave's 10 floors, then Quicksand Pit's 10: halfway down.
        const quicksand = getDungeonById('quicksand-cave')!;
        expect(quicksand.tilesetSections![0].fromFloor).toBe(Math.floor((10 * quicksand.floors) / 20) + 1);
        // Temporal Tower's 13 floors, then Temporal Spire's 10. Ours is 23
        // regular floors too, so the Spire is EoS's own B14F: in whole
        // numbers, never 13/23 of 23 as a float (12.999…, one floor early).
        const tower = getDungeonById('temporal-tower')!;
        expect(tower.floors).toBe(23);
        expect(tower.tilesetSections![0].fromFloor).toBe(14);
        // No EoS split known: halfway.
        const wish = getDungeonById('wish-cave')!;
        expect(wish.tilesetSections![0].fromFloor).toBe(Math.floor(wish.floors / 2) + 1);
    });

    it('Purity Forest changes every quarter of the way down', () => {
        const forest = getDungeonById('purity-forest')!;
        expect(forest.floors).toBe(12);
        expect(forest.tilesetSections!.map(s => s.fromFloor)).toEqual([4, 7, 10]);
    });
});

describe('tilesetForFloor', () => {
    const forest = getDungeonById('purity-forest')!;

    it("wears the dungeon's own tileset above its first section, each section from its floor, the deepest through the boss", () => {
        const worn = Array.from({ length: forest.floors + 1 }, (_, i) => tilesetForFloor(forest, i + 1));
        expect(worn).toEqual([
            'PurityForest2', 'PurityForest2', 'PurityForest2',
            'PurityForest4', 'PurityForest4', 'PurityForest4',
            'PurityForest6', 'PurityForest6', 'PurityForest6',
            'PurityForest7', 'PurityForest7', 'PurityForest7',
            'PurityForest7',
        ]);
    });

    it('is the own tileset on every floor of a dungeon with no sections', () => {
        const woods = getDungeonById('tiny-woods')!;
        expect(woods.tilesetSections).toBeUndefined();
        for (let floor = 1; floor <= woods.floors + 1; floor++) expect(tilesetForFloor(woods, floor)).toBe('TinyWoods');
    });
});

describe('deepSections', () => {
    const base = { ...getDungeonById('tiny-woods')!, floors: 10 };

    it('never starts a section on floor 1 or past the last regular floor', () => {
        const def = deepSections(base, [
            { tileset: 'A', after: [0, 1] },
            { tileset: 'B', after: [1, 1] },
        ]);
        expect(def.tilesetSections).toEqual([
            { tileset: 'A', fromFloor: 2 },
            { tileset: 'B', fromFloor: 10 },
        ]);
    });

    it('keeps every other field of the row', () => {
        const def = deepSections(base, [{ tileset: 'A', after: [1, 2] }]);
        expect({ ...def, tilesetSections: undefined }).toEqual({ ...base, tilesetSections: undefined });
        expect(def.tilesetSections).toEqual([{ tileset: 'A', fromFloor: 6 }]);
    });
});
