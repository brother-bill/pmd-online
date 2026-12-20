import { afterEach, describe, expect, it } from 'vitest';
import { floorGenerationProfile, floorGenerationProps } from './floor-generation-profile';
import { DungeonGenerator } from './dungeon-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { STORY_RUNS } from '../../../story/config/story-runs.config';
import type { FloorPropertiesOverride } from '../../../../shared/types/floor-properties-override';
import { MinorGenerationType } from '../../../../shared/lib/floor-generator/enums';
import type { FloorProperties } from '../../../../shared/lib/floor-generator/key_types';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';

/**
 * Traps and Monster Houses by dungeon level (owner, 2026-12-04), and the
 * per-dungeon override layer laid over them.
 */

/**
 * The owner's table, by dungeon level, written out rather than read back from
 * BALANCE. The Monster House column was 0/5/10/15/20 until generator 20
 * (owner, Discord 2026-12-19: "swung a little too far on the later dungeons").
 * DL 9-11's trap density was 1, which lays none, until generator 21 (owner
 * on #5508, 2026-12-06: density 2, one trap a floor), and a house laid traps
 * with no cap of its own until generator 21 too (`houseTrap`, player report
 * 2026-12-19: six traps in one small room).
 */
const OWNER_CURVE = [
    { minDl: 1, maxDl: 5, trap: 0, house: 0, houseTrap: 0 },
    { minDl: 6, maxDl: 8, trap: 0, house: 5, houseTrap: 0 },
    { minDl: 9, maxDl: 11, trap: 2, house: 8, houseTrap: 0 },
    { minDl: 12, maxDl: 14, trap: 3, house: 10, houseTrap: 1 },
    { minDl: 15, maxDl: MAX_LEVEL, trap: 5, house: 12, houseTrap: 2 },
] as const;

/** The owner named each band by its first and last dungeon. */
const OWNER_NAMES: Record<number, readonly [string, string]> = {
    0: ['tiny-woods', 'mt-thunder'],
    1: ['mt-blaze', 'buried-relic'],
    2: ['lightning-field', 'northwind-field'],
    3: ['surrounded-sea', 'aegis-cave-rock'],
};

const overrides = BALANCE.floorPropertyOverrides as Record<string, FloorPropertiesOverride>;
/** Rows a test laid in, with what each id held before (BALANCE is one object for the whole worker). */
const replaced = new Map<string, FloorPropertiesOverride | undefined>();
function withRow(id: string, row: FloorPropertiesOverride): void {
    if (!replaced.has(id)) replaced.set(id, overrides[id]);
    overrides[id] = row;
}

afterEach(() => {
    for (const [id, before] of replaced) {
        if (before === undefined) delete overrides[id];
        else overrides[id] = before;
    }
    replaced.clear();
});

/**
 * Trap tiles `trap_density` laid. A room feature's island carries a trap of
 * its own on top of those (dungeon-mystery marks it `f_special_tile`, and the
 * wiki's room-feature note says so), so it is not counted here.
 */
const trapTiles = (config: Parameters<typeof DungeonGenerator.generateDungeonSync>[0]): number => {
    const steps = DungeonGenerator.generateDungeonSync({ storeAllSteps: false, ...config }).generationSteps;
    return countTraps(steps[steps.length - 1]);
};

type GenerationStep = ReturnType<typeof DungeonGenerator.generateDungeonSync>['generationSteps'][number];
const countTraps = (step: GenerationStep, special = false): number =>
    step.dungeon_data.list_tiles.flat().filter(tile => tile.spawn_or_visibility_flags.f_trap && (special || !tile.spawn_or_visibility_flags.f_special_tile)).length;

/**
 * What the floor's own trap step laid (`SpawnNonEnemies`'
 * `RandRange(floor(d / 2), d)`), read at that step: the trap tiles it added
 * to the ones before it, a room feature's special tile included (the step
 * may pick one). On a finished floor one may be gone again, because
 * `ResolveInvalidSpawns` clears a trap the stairs were later put on, as
 * Explorers of Sky does. A floor with a Monster House is reported, since the
 * floor's trap may land on a tile the house already trapped.
 */
const trapStep = (config: Parameters<typeof DungeonGenerator.generateDungeonSync>[0]): { laid: number; finished: number; house: boolean } => {
    const steps = DungeonGenerator.generateDungeonSync({ ...config, storeAllSteps: true }).generationSteps;
    const at = steps.findIndex(step => step.generation_type === MinorGenerationType.GEN_TYPE_SPAWN_TRAPS);
    const last = steps[steps.length - 1];
    return {
        laid: at <= 0 ? 0 : countTraps(steps[at], true) - countTraps(steps[at - 1], true),
        finished: countTraps(last),
        house: last.floor_generation_status.has_monster_house,
    };
};

/**
 * A Monster House's own traps and items on a floor built to have one
 * (`monster_house_chance` 100; a floor that rolls a Kecleon Shop still has
 * none). The floor's own trap density is set to 1, which lays no trap of
 * its own (`RandRange(0, 1)`) yet still lets the house lay traps
 * (`nonstory_flag`), so every trap in the house is the house's. The cap is
 * the dungeon level's (`houseTrapMax`), or none at all when `uncapped`
 * (how every house laid before generator 21). `null` when the floor has no
 * house.
 */
const houseContents = (dungeonLevel: number, seed: number, uncapped = false): { traps: number; items: string; tiles: number } | null => {
    const floorProperties: Partial<FloorProperties> = {
        monster_house_chance: 100,
        trap_density: 1,
        ...(uncapped ? { monster_house_trap_max: undefined } : {}),
    };
    const steps = DungeonGenerator.generateDungeonSync({ storeAllSteps: false, seed, dungeonLevel, floorProperties }).generationSteps;
    const last = steps[steps.length - 1];
    if (!last.floor_generation_status.has_monster_house) return null;
    let traps = 0;
    let tiles = 0;
    const items: string[] = [];
    last.dungeon_data.list_tiles.forEach((column, x) => column.forEach((tile, y) => {
        if (!tile.terrain_flags.f_in_monster_house) return;
        tiles++;
        if (tile.spawn_or_visibility_flags.f_trap && !tile.spawn_or_visibility_flags.f_special_tile) traps++;
        if (tile.spawn_or_visibility_flags.f_item) items.push(`${x},${y}`);
    }));
    return { traps, items: items.join('|'), tiles };
};

describe('the dungeon-level curve', () => {
    it.each(OWNER_CURVE)('DL $minDl-$maxDl: trap density $trap, Monster House $house%, at most $houseTrap traps in a house', ({ minDl, maxDl, trap, house, houseTrap }) => {
        for (let dl = minDl; dl <= maxDl; dl++) {
            const { floor } = floorGenerationProfile(dl);
            expect(floor.trap_density, `DL ${dl}`).toBe(trap);
            expect(floor.monster_house_chance, `DL ${dl}`).toBe(house);
            expect(floor.monster_house_trap_max, `DL ${dl}`).toBe(houseTrap);
        }
    });

    it("puts the owner's dungeons in the owner's bands", () => {
        const quest = [...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index);
        OWNER_CURVE.slice(0, 4).forEach((band, i) => {
            const inBand = quest.filter(def => {
                const dl = dungeonLevel(def.index);
                return dl >= band.minDl && dl <= band.maxDl;
            });
            expect([inBand[0].id, inBand[inBand.length - 1].id]).toEqual(OWNER_NAMES[i]);
        });
    });

    it('leaves enemy density flat, the deep floors at the old trap density, and free roam at the pre-curve figures', () => {
        for (let dl = 1; dl <= MAX_LEVEL; dl++) expect(floorGenerationProfile(dl).floor.enemy_density).toBe(4);
        // Free roam (no DL: the dev generator, an unseeded floor) keeps the
        // pre-curve figures, the Monster House's 20% included.
        expect(floorGenerationProfile().floor.trap_density).toBe(5);
        expect(floorGenerationProfile().floor.monster_house_chance).toBe(20);
        // Its house traps are capped as the deepest band's, whose density it shares.
        expect(floorGenerationProfile().floor.monster_house_trap_max).toBe(2);
    });

    it('is what the generator lays: no trap on a first-dungeon floor, traps on a deep one', () => {
        const seeds = Array.from({ length: 12 }, (_, i) => 1000 + i * 97);
        expect(seeds.map(seed => trapTiles({ seed, dungeonLevel: 3 }))).toEqual(seeds.map(() => 0));
        expect(seeds.some(seed => trapTiles({ seed, dungeonLevel: 20 }) > 0)).toBe(true);
    });

    it('lays exactly one trap on a DL 10 floor and none from DL 1 to 8 (owner on #5508, 2026-12-06)', () => {
        // Density 2 is RandRange(1, 2): one trap, every floor. Density 1,
        // which DL 9-11 had until generator 21, was RandRange(0, 1): none.
        const seeds = Array.from({ length: 16 }, (_, i) => 3000 + i * 131);
        const deep = seeds.map(seed => trapStep({ seed, dungeonLevel: 10 })).filter(floor => !floor.house);
        expect(deep.length).toBeGreaterThan(10);
        expect(deep.map(floor => floor.laid)).toEqual(deep.map(() => 1));
        // A finished floor keeps it unless the stairs took its tile.
        expect(deep.every(floor => floor.finished <= 1)).toBe(true);
        expect(deep.filter(floor => floor.finished === 1).length).toBeGreaterThan(deep.length / 2);
        for (let dl = 1; dl <= 8; dl++) {
            expect(seeds.slice(0, 6).map(seed => trapTiles({ seed, dungeonLevel: dl })), `DL ${dl}`).toEqual([0, 0, 0, 0, 0, 0]);
        }
    }, 30_000); // every generation step of 16 floors is cloned (about 4 s here); 5 s is too tight on a loaded runner

    /**
     * Player report 2026-12-19: six traps in one small room on floor 8 of an
     * 18-floor water dungeon. A house picks at least 6 of its tiles, however
     * small the room, and each pick was a trap on a coin flip, so a small
     * house laid about 3.5 traps and up to 7. Since generator 21 it lays at
     * most `houseTrapMax`: 2 from DL 15, 1 at DL 12-14, none below.
     */
    const HOUSE_SEEDS = Array.from({ length: 80 }, (_, i) => 7000 + i * 613);
    it.each([[7, 0], [10, 0], [13, 1], [20, 2], [60, 2]] as const)('a Monster House at DL %i lays at most %i traps, and the same items it laid uncapped', (dl, cap) => {
        let houses = 0;
        let small = 0;
        let overUncapped = 0;
        for (const seed of HOUSE_SEEDS) {
            const capped = houseContents(dl, seed);
            if (!capped) continue;
            houses++;
            if (capped.tiles <= 20) small++;
            expect(capped.traps, `DL ${dl} seed ${seed} (${capped.tiles} tiles)`).toBeLessThanOrEqual(cap);
            // The coin flip is still drawn for every pick, and a trap pick
            // past the cap lays nothing: the house's items are the ones it
            // laid with no cap, tile for tile.
            const uncapped = houseContents(dl, seed, true)!;
            expect(uncapped.items, `DL ${dl} seed ${seed}`).toBe(capped.items);
            if (uncapped.traps > cap) overUncapped++;
        }
        expect(houses, `DL ${dl}`).toBeGreaterThan(HOUSE_SEEDS.length / 2);
        // The sweep reaches the case the player met (a small room on a DL 15+
        // floor's large layout; the medium layout of DL 6-14 builds bigger
        // rooms), and the cap bites.
        if (dl >= 15) expect(small, `DL ${dl}: houses of 20 tiles or fewer`).toBeGreaterThan(0);
        expect(overUncapped, `DL ${dl}: houses that laid more than ${cap} with no cap`).toBeGreaterThan(houses / 4);
    }, 30_000);

    it('builds ordinary floors: a fixed_room_id of 1 built no Monster House anywhere until generator 18 (Discord 2026-12-11)', () => {
        // The generator's GetFloorType reads a fixed_room_id of 1 to 0x6E as
        // a fixed floor and builds no Monster House on one, which is how a 1
        // here hid them all while the curve above read as if they existed.
        for (let dl = 1; dl <= MAX_LEVEL; dl++) expect(floorGenerationProfile(dl).floor.fixed_room_id, `DL ${dl}`).toBe(0);
        for (const id of [PIT_ID, RAID_ID]) expect(floorGenerationProfile(40, id).floor.fixed_room_id, id).toBe(0);
        expect(floorGenerationProfile().floor.fixed_room_id).toBe(0);
    });

    /**
     * The rate a player meets, on real floors (Discord 2026-12-19: "4 monster
     * houses ... in one dungeon and its only floor 8/15"). Each band's chance
     * is a ceiling: a floor with a Kecleon Shop never takes a house, so the
     * share comes out a little under the setting (about 0.9 of it). Bounds
     * are the setting give or take 2.5 standard deviations of HOUSE_FLOORS
     * draws, the low one scaled by the shop-free share. The seeds are fixed,
     * so the count moves only when the generator or the table does.
     */
    const HOUSE_FLOORS = 200;
    const housesAt = (dl: number, floors: number): number => {
        let count = 0;
        for (let i = 0; i < floors; i++) {
            const seed = 5000 + i * 7919;
            const steps = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed, dungeonLevel: dl }).result.generationSteps;
            if (steps[steps.length - 1].floor_generation_status.has_monster_house) count++;
        }
        return count;
    };

    it.each(OWNER_CURVE.map(band => [band.minDl, band.maxDl, band.house] as const))('DL %i-%i builds a Monster House on at most %i percent of floors, measured', (minDl, _maxDl, house) => {
        // The deepest band is measured at Sky Tower's level, the rest at their first.
        const dl = minDl === 15 ? 21 : minDl;
        const houses = housesAt(dl, HOUSE_FLOORS);
        if (house === 0) {
            expect(houses, `DL ${dl}`).toBe(0);
            return;
        }
        const p = house / 100;
        const sd = Math.sqrt(HOUSE_FLOORS * p * (1 - p));
        expect(houses, `DL ${dl}: ${houses} of ${HOUSE_FLOORS}`).toBeGreaterThan(Math.max(0, HOUSE_FLOORS * p * 0.75 - 2.5 * sd));
        expect(houses, `DL ${dl}: ${houses} of ${HOUSE_FLOORS}`).toBeLessThan(HOUSE_FLOORS * p + 2.5 * sd);
    }, 60_000); // 200 floors a band; 5 s is too tight on a loaded CI runner (bump 50098342414)

    it("hands every registry dungeon its band's numbers: no dungeon gets more houses or traps than its band (Discord 2026-12-19)", () => {
        // The generator's only per-dungeon inputs are the dungeon level, the
        // override row (`floorProfileId`) and the buried-item density, so a
        // dungeon whose profile equals its level's, buried items aside, gets
        // exactly the band's measured rate above. A dungeon that "has a lot
        // more Monster Houses" can only be one whose floor profile says so.
        for (const def of DUNGEON_REGISTRY) {
            const dl = dungeonLevel(def.index);
            const band = OWNER_CURVE.find(b => dl >= b.minDl && dl <= b.maxDl)!;
            const { floor } = floorGenerationProfile(dl, def.id, def);
            expect(floor.monster_house_chance, def.id).toBe(band.house);
            expect(floor.trap_density, def.id).toBe(band.trap);
            expect(floor.monster_house_trap_max, def.id).toBe(band.houseTrap);
            expect({ ...floor, buried_item_density: 0 }, def.id).toEqual({ ...floorGenerationProfile(dl).floor, buried_item_density: 0 });
        }
    });

    it('is the same table the bare props carry (the treasure sim and the e2e seed checks read those)', () => {
        for (const dl of [1, 6, 9, 12, 15, 60]) {
            const props = floorGenerationProps(dl);
            expect(props.trap_density).toBe(floorGenerationProfile(dl).floor.trap_density);
            expect(props.monster_house_chance).toBe(floorGenerationProfile(dl).floor.monster_house_chance);
            expect(props.monster_house_trap_max).toBe(floorGenerationProfile(dl).floor.monster_house_trap_max);
        }
    });
});

describe('the override layer', () => {
    it('gives the Pit its own row, empty today: the Pit plays the base curve', () => {
        expect(Object.keys(BALANCE.floorPropertyOverrides)).toContain(PIT_ID);
        for (const dl of [3, 12, 40]) {
            expect(floorGenerationProfile(dl, PIT_ID).floor).toEqual(floorGenerationProfile(dl).floor);
        }
    });

    it('is keyed only by ids a run can carry', () => {
        const known = new Set([...DUNGEON_REGISTRY.map(def => def.id), PIT_ID, RAID_ID, ...Object.keys(STORY_RUNS)]);
        for (const id of Object.keys(BALANCE.floorPropertyOverrides)) expect(known, id).toContain(id);
    });

    it('wins over the curve for its own dungeon only', () => {
        withRow('mt-blaze', { trap_density: 9, monster_house_chance: 50 });
        const own = floorGenerationProfile(7, 'mt-blaze');
        expect(own.profileId).toBe('mt-blaze');
        expect(own.floor.trap_density).toBe(9);
        expect(own.floor.monster_house_chance).toBe(50);
        // Everything it does not name is still the curve's for that DL.
        expect({ ...own.floor, trap_density: 0, monster_house_chance: 5 }).toEqual(floorGenerationProfile(7).floor);
        // Another dungeon at the same DL, and no id at all, keep the curve.
        expect(floorGenerationProfile(7, 'western-cave').floor).toEqual(floorGenerationProfile(7).floor);
        expect(floorGenerationProfile(7).floor.trap_density).toBe(0);
    });

    it('merges room flags flag by flag', () => {
        withRow('mt-blaze', { room_flags: { f_secondary_terrain_generation: false } });
        const flags = floorGenerationProfile(7, 'mt-blaze').floor.room_flags;
        expect(flags.f_secondary_terrain_generation).toBe(false);
        expect(flags.f_room_imperfections).toBe(floorGenerationProfile(7).floor.room_flags.f_room_imperfections);
    });

    it('reaches the generator through floorProfileId, and a caller override still wins', () => {
        withRow(PIT_ID, { trap_density: 0 });
        const seeds = Array.from({ length: 12 }, (_, i) => 1000 + i * 97);
        expect(seeds.map(seed => trapTiles({ seed, dungeonLevel: 20, floorProfileId: PIT_ID }))).toEqual(seeds.map(() => 0));
        expect(seeds.some(seed => trapTiles({ seed, dungeonLevel: 20, floorProfileId: PIT_ID, floorProperties: { trap_density: 5 } }) > 0)).toBe(true);
    });
});
