import { fingerprintFloor } from '../../../../testing/floor-fingerprint';
import type { FloorFingerprint } from '../../../../testing/floor-fingerprint';
import { DungeonGenerator } from './dungeon-generator/dungeon-generator';
import type { Tile } from '../../../shared/lib/floor-generator';
import { floorContentsSeed, freshContentsSalt, rerollMonsterSpawnTiles } from './floor-contents';
import { floorSeedFrom } from '../../../shared/lib/util/rng';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';

/**
 * Rescues reroll a floor's contents and keep its layout (owner 2026-12-06):
 * a rescued floor replayed its seed byte for byte, so players fainted on
 * purpose beside a shiny or a box and got it back on every rescue, the
 * rescuer included. A rescue run and a resume now roll the floor's contents
 * on a per-visit salt (`floor-contents.ts`); these specs hold the three
 * halves of that promise over the real floor build
 * (`src/testing/floor-fingerprint.ts` mirrors the scene's order):
 *
 * - the LAYOUT is the seed's on every visit, so the rescuer still reaches
 *   the fallen team,
 * - the CONTENTS differ between two visits of one rescue,
 * - the same salt rolls the same contents, which is how every member of a
 *   party agrees on them (the run start carries the starter's salt).
 *
 * An unsalted floor (every run that is neither a rescue nor a resume) is
 * pinned unchanged by `floor-purity.spec.ts`.
 */

const CASES = [
    { dungeonId: 'tiny-woods', floor: 3, seed: 123456789 },
    { dungeonId: 'surrounded-sea', floor: 1, seed: -42 },
    { dungeonId: 'sky-tower', floor: 5, seed: 0x5eed1234 },
    { dungeonId: 'mt-thunder', floor: 4, seed: 9001 },
] as const;

/** Two visits of one rescue: two salts `freshContentsSalt` could deal. */
const VISIT_A = 0x1234567;
const VISIT_B = 0x7654321;

/** Everything a floor IS rather than what lies on it. */
function layout(print: FloorFingerprint) {
    return {
        terrain: print.terrain,
        walkable: print.walkable,
        secondary: print.secondary,
        spawn: print.spawn,
        stairs: print.stairs,
        stairTiles: print.stairTiles,
        traps: print.traps,
        monsterHouse: print.monsterHouse,
        shop: print.shop,
        // Where the generator put items (floor and buried): kept, so a resume's
        // looted tiles still name the right tiles. What they ARE rerolls.
        itemTiles: tilesOf(print.items),
        buriedTiles: tilesOf(print.buried),
    };
}

/** What lies on the floor: the rolls a farmer was after. */
function contents(print: FloorFingerprint) {
    return { items: print.items, buried: print.buried, spawnTiles: print.spawnTiles, stream: print.stream };
}

function tilesOf(list: string): string {
    return list
        .split('|')
        .filter(Boolean)
        .map(entry => entry.split(':')[0])
        .join('|');
}

describe('floorContentsSeed', () => {
    it('is the layout seed itself when the visit has no salt', () => {
        for (const seed of [0, 1, -42, 0x7fffffff, -0x80000000]) {
            expect(floorContentsSeed(seed, null)).toBe(seed);
        }
    });

    it('is a stable sub-seed of the layout seed per salt, and differs per salt', () => {
        const layoutSeed = floorSeedFrom(4242, 3);
        expect(floorContentsSeed(layoutSeed, VISIT_A)).toBe(floorContentsSeed(layoutSeed, VISIT_A));
        expect(floorContentsSeed(layoutSeed, VISIT_A)).not.toBe(layoutSeed);
        expect(floorContentsSeed(layoutSeed, VISIT_A)).not.toBe(floorContentsSeed(layoutSeed, VISIT_B));
    });
});

describe('freshContentsSalt', () => {
    it('is never 0 and always a positive int32, at both ends of the roll', () => {
        for (const roll of [0, 0.5, 0.999999999]) {
            const salt = freshContentsSalt(() => roll);
            expect(salt).toBeGreaterThanOrEqual(1);
            expect(salt).toBeLessThanOrEqual(0x7fffffff);
            expect(Number.isInteger(salt)).toBe(true);
        }
    });
});

describe('a rescued floor: same layout, fresh contents', () => {
    for (const { dungeonId, floor, seed } of CASES) {
        describe(`${dungeonId} B${floor}F seed ${seed}`, () => {
            const original = fingerprintFloor(dungeonId, floor, seed);
            const visitA = fingerprintFloor(dungeonId, floor, seed, VISIT_A);
            const visitB = fingerprintFloor(dungeonId, floor, seed, VISIT_B);

            it('keeps the layout the fallen team walked, on every visit', () => {
                expect(layout(visitA)).toEqual(layout(original));
                expect(layout(visitB)).toEqual(layout(original));
            });

            it('rolls other contents on each visit, and none of them is the original', () => {
                expect(visitA.stream).not.toBe(original.stream);
                expect(visitB.stream).not.toBe(original.stream);
                expect(visitA.stream).not.toBe(visitB.stream);
                expect(contents(visitA)).not.toEqual(contents(original));
                expect(contents(visitA)).not.toEqual(contents(visitB));
            });

            it('rolls the same contents for the same salt (every member of a party)', () => {
                expect(fingerprintFloor(dungeonId, floor, seed, VISIT_A)).toEqual(visitA);
            });

            it('deals as many wild Pokémon as the generator did', () => {
                const count = (print: FloorFingerprint) => print.spawnTiles.split('|').filter(Boolean).length;
                expect(count(visitA)).toBe(count(original));
                expect(count(visitB)).toBe(count(original));
            });
        });
    }

    it('rerolls the items themselves, not just the stream after them', () => {
        // Over the cases, at least one floor's items read differently: an
        // item is one draw of a large pool, so all four matching would mean
        // the item pass never saw the salt.
        const moved = CASES.filter(({ dungeonId, floor, seed }) =>
            fingerprintFloor(dungeonId, floor, seed, VISIT_A).items !== fingerprintFloor(dungeonId, floor, seed).items,
        );
        expect(moved.length).toBeGreaterThan(0);
    });

    it('rerolls the wild Pokémon\'s tiles', () => {
        const moved = CASES.filter(({ dungeonId, floor, seed }) =>
            fingerprintFloor(dungeonId, floor, seed, VISIT_A).spawnTiles !== fingerprintFloor(dungeonId, floor, seed).spawnTiles,
        );
        expect(moved.length).toBe(CASES.length);
    });
});

describe('rerollMonsterSpawnTiles', () => {
    function generate(dungeonId: string, floor: number, seed: number) {
        const def = getDungeonById(dungeonId)!;
        const generated = DungeonGenerator.generateReachableFloor({
            storeAllSteps: false,
            seed: floorSeedFrom(seed, floor),
            dungeonLevel: dungeonLevel(def.index),
            floorProfileId: def.id,
            dungeon: def,
        });
        const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
        const info = step.dungeon_generation_info;
        return { tiles: step.dungeon_data.list_tiles, spawn: { x: info.player_spawn_x, y: info.player_spawn_y } };
    }

    function flagged(tiles: Tile[][]): { x: number; y: number; tile: Tile }[] {
        const out: { x: number; y: number; tile: Tile }[] = [];
        tiles.forEach((column, x) =>
            column.forEach((tile, y) => {
                if (tile.spawn_or_visibility_flags.f_monster) out.push({ x, y, tile });
            }),
        );
        return out;
    }

    it('keeps the house\'s share in the house and puts the rest on tiles the generator could use', () => {
        for (const { dungeonId, floor, seed } of CASES) {
            const { tiles, spawn } = generate(dungeonId, floor, seed);
            const before = flagged(tiles);
            const insideBefore = before.filter(e => e.tile.terrain_flags.f_in_monster_house).length;
            const dealt = rerollMonsterSpawnTiles(tiles, 77, spawn);
            const after = flagged(tiles);
            expect(dealt).toBe(after.length);
            expect(after.length).toBe(before.length);
            expect(after.filter(e => e.tile.terrain_flags.f_in_monster_house).length).toBe(insideBefore);
            for (const { x, y, tile } of after) {
                expect(x === spawn.x && y === spawn.y).toBe(false);
                expect(tile.terrain_flags.terrain_type).toBe(1);
                expect(tile.room_index).not.toBe(0xff);
                expect(tile.terrain_flags.f_in_kecleon_shop).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                if (!tile.terrain_flags.f_in_monster_house) {
                    expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
                }
            }
        }
    });

    it('deals the same tiles from the same seed', () => {
        const a = generate('sky-tower', 5, 0x5eed1234);
        const b = generate('sky-tower', 5, 0x5eed1234);
        rerollMonsterSpawnTiles(a.tiles, 99, a.spawn);
        rerollMonsterSpawnTiles(b.tiles, 99, b.spawn);
        expect(flagged(a.tiles).map(e => `${e.x},${e.y}`)).toEqual(flagged(b.tiles).map(e => `${e.x},${e.y}`));
    });
});
