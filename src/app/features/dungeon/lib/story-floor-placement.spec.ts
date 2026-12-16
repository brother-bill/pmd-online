import { describe, expect, it } from 'vitest';
import {
    DungeonGenerator,
    floorGenerationProps,
    floorHasHiddenStairs,
} from './dungeon-generator/dungeon-generator';
import { DungeonStateManager } from './dungeon-state';
import { floorExit, isRoomIndex, storyObjectRoom, storyObjectTiles } from './story-floor-placement';
import type { FloorSpawnInfo } from './story-floor-placement';
import { Tile } from '../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../shared/types/grid';
import { floorSeedFrom, gameplaySeedForFloor, seedGameplayRng } from '../../../shared/lib/util/rng';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';
import { reservedSpawnTiles } from '../../multiplayer/lib/mp-spawn';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import { STORY_FLOOR_OBJECTS } from '../../story/config/story-floor-encounters.config';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/** A 10x1 strip: rooms 0 (x<3), 1 (x 3-5), 2 (x 6-9); anything else a corridor. */
const strip = (pos: GridPosition) => (pos.y !== 0 || pos.x < 0 || pos.x > 9 ? 0xff : pos.x < 3 ? 0 : pos.x < 6 ? 1 : 2);
const STRIP = { width: 10, height: 1 };

describe('floorExit', () => {
    const info = (x: number, y: number): FloorSpawnInfo => ({ player_spawn_x: 1, player_spawn_y: 1, stairs_spawn_x: x, stairs_spawn_y: y });
    const hidden = { x: 2, y: 9, hidden: true, sealed: false };
    const sealed = { x: 3, y: 4, hidden: false, sealed: true };
    const real = { x: 20, y: 7, hidden: false, sealed: false };

    it("reads the generator's exit, never the stair list's first entry", () => {
        // Column order puts the hidden and the sealed staircase first
        expect(floorExit(info(20, 7), [hidden, sealed, real])).toEqual({ x: 20, y: 7 });
    });

    it('falls back to the first open, unsealed stair only with no generator word', () => {
        expect(floorExit(info(-1, -1), [hidden, sealed, real])).toEqual({ x: 20, y: 7 });
        expect(floorExit(undefined, [hidden, sealed])).toBeNull();
        expect(floorExit(null, [])).toBeNull();
    });
});

describe('storyObjectRoom', () => {
    it("picks the stairs' room over the lowest index: every player walks into it", () => {
        expect(storyObjectRoom(strip, { x: 0, y: 0 }, STRIP, { x: 8, y: 0 })).toEqual({ room: 2, stairsRoom: true, spawnRoom: false });
        expect(storyObjectRoom(strip, { x: 8, y: 0 }, STRIP, { x: 4, y: 0 })).toEqual({ room: 1, stairsRoom: true, spawnRoom: false });
    });

    it('keeps the stairs room when the stairs share the spawn room (R81: no other room is guaranteed)', () => {
        expect(storyObjectRoom(strip, { x: 7, y: 0 }, STRIP, { x: 9, y: 0 })).toEqual({ room: 2, stairsRoom: true, spawnRoom: true });
    });

    it('falls back to the lowest non-spawn room only when the stairs are in no room', () => {
        expect(storyObjectRoom(strip, { x: 0, y: 0 }, STRIP, { x: 3, y: 5 })).toEqual({ room: 1, stairsRoom: false, spawnRoom: false });
        expect(storyObjectRoom(strip, { x: 4, y: 0 }, STRIP, null)).toEqual({ room: 0, stairsRoom: false, spawnRoom: false });
    });

    it('returns null when the floor has no room to give', () => {
        const one = (pos: GridPosition) => (pos.x < 5 && pos.y === 0 ? 3 : 0xff);
        expect(storyObjectRoom(one, { x: 1, y: 0 }, STRIP, null)).toBeNull();
        expect(storyObjectRoom(() => 0xff, { x: 1, y: 0 }, STRIP, null)).toBeNull();
    });
});

/** A width x height grid of plain room-`room` floor, with whatever `edit` changes. */
function grid(width: number, height: number, room: number, edit: (tile: Tile, x: number, y: number) => void = () => {}): Tile[][] {
    return Array.from({ length: width }, (_, x) =>
        Array.from({ length: height }, (_, y) => {
            const tile = new Tile();
            tile.room_index = room;
            tile.terrain_flags.terrain_type = 1;
            edit(tile, x, y);
            return tile;
        }),
    );
}

describe('storyObjectTiles', () => {
    it('orders the room nearest the exit first, ties by x then y, never the exit itself', () => {
        const tiles = grid(7, 7, 4);
        const exit = { x: 3, y: 3 };
        const order = storyObjectTiles(tiles, 4, exit);
        expect(order[0]).toEqual({ x: 2, y: 3 });
        expect(order.slice(0, 4)).toEqual([{ x: 2, y: 3 }, { x: 3, y: 2 }, { x: 3, y: 4 }, { x: 4, y: 3 }]);
        expect(order).not.toContainEqual(exit);
        expect(order).toHaveLength(48);
    });

    it("leaves out other rooms, walls, water and every tile the generator or the floor already gave away", () => {
        const tiles = grid(5, 1, 4, (tile, x) => {
            if (x === 0) tile.room_index = 5;
            if (x === 1) tile.spawn_or_visibility_flags.f_monster = true;
            if (x === 2) tile.terrain_flags.terrain_type = 2;
        });
        const exit = { x: 4, y: 0 };
        expect(storyObjectTiles(tiles, 4, exit)).toEqual([{ x: 3, y: 0 }]);
        expect(storyObjectTiles(tiles, 4, exit, { claimed: new Set(['3,0']) })).toEqual([]);
    });

    it("keeps clear of the party's opening tiles and the ring around them, giving the ring back only if nothing else is left", () => {
        const tiles = grid(9, 1, 4);
        const exit = { x: 2, y: 0 };
        // The leader starts beside the stairs: its ring would have been the pick
        expect(storyObjectTiles(tiles, 4, exit).slice(0, 2)).toEqual([{ x: 1, y: 0 }, { x: 3, y: 0 }]);
        expect(storyObjectTiles(tiles, 4, exit, { party: [{ x: 0, y: 0 }] }).slice(0, 2)).toEqual([{ x: 3, y: 0 }, { x: 4, y: 0 }]);
        const small = grid(3, 1, 4);
        expect(storyObjectTiles(small, 4, { x: 0, y: 0 }, { party: [{ x: 1, y: 0 }] })).toEqual([{ x: 1, y: 0 }, { x: 2, y: 0 }]);
    });

    it('is the same list whatever order the caller met the floor in (no client state)', () => {
        const tiles = grid(6, 6, 2);
        const exit = { x: 5, y: 0 };
        expect(storyObjectTiles(tiles, 2, exit)).toEqual(storyObjectTiles(tiles.map(column => [...column]), 2, exit));
    });
});

/**
 * Real floors. Each floor R81 names (`STORY_FLOOR_OBJECTS`), built the way
 * `floor-fingerprint.ts` builds one, over a spread of run seeds: the object's
 * room is always the room of the generator's exit, its tile is in that room
 * and never on a stair, the party's opening ring or a flagged tile.
 */
interface BuiltFloor {
    tiles: Tile[][];
    info: FloorSpawnInfo;
    state: DungeonStateManager;
}

function buildFloor(dungeonId: string, floor: number, runSeed: number): BuiltFloor {
    const def = getDungeonById(dungeonId);
    if (!def) throw new Error(`no dungeon ${dungeonId}`);
    const floorSeed = floorSeedFrom(runSeed, floor);
    const hiddenStairs = floorHasHiddenStairs(floorSeed);
    const generated = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs,
        floorProperties: floorGenerationProps(dungeonLevel(def.index)),
    });
    const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    const state = new DungeonStateManager();
    state.processGenerationResult(
        step.dungeon_data.list_tiles,
        NEUTRAL_LOOT_KEY,
        hiddenStairs && info.hidden_stairs_spawn_x >= 0 ? { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y } : undefined,
    );
    return { tiles: step.dungeon_data.list_tiles, info, state };
}

function place(built: BuiltFloor) {
    const { tiles, info, state } = built;
    const roomAt = (pos: GridPosition) => tiles[pos.x]?.[pos.y]?.room_index ?? 0xff;
    const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
    const exit = floorExit(info, state.getStairLocations());
    const placement = storyObjectRoom(roomAt, spawn, { width: tiles.length, height: tiles[0].length }, exit);
    const walkable = (x: number, y: number) => (tiles[x]?.[y]?.terrain_flags.terrain_type ?? 0) !== 0;
    const party = [...reservedSpawnTiles(spawn, walkable)].map(at => {
        const [x, y] = at.split(',').map(Number);
        return { x, y };
    });
    const claimed = new Set([...state.getStairLocations(), ...state.getShopTiles(), ...state.getShopDoorTiles()].map(at => `${at.x},${at.y}`));
    const tile = placement ? storyObjectTiles(tiles, placement.room, placement.stairsRoom ? exit : null, { claimed, party })[0] ?? null : null;
    return { roomAt, spawn, exit, placement, party, tile };
}

const SEEDS = Array.from({ length: 24 }, (_, i) => 1009 + i * 7919);

describe('R81 on the real floors', () => {
    const homes = STORY_FLOOR_OBJECTS.map(object => {
        const home = BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats).find(beat => beat.id === object.beat)?.home;
        if (home?.kind !== 'floor') throw new Error(`${object.beat} has no floor home`);
        return { beat: object.beat, dungeonId: home.dungeonId, floor: home.floor };
    });

    it('knows the home floor of every object', () => {
        expect(homes.map(h => `${h.beat}@${h.dungeonId}/${h.floor}`)).toEqual([
            'act1.first-graypatch@mt-thunder/3',
            'act3.corsola-bound@spacial-rift/12',
            'act3.star-dreaming@the-nightmare/6',
            'act3.wingull-bound@the-nightmare/9',
            'act3.pachirisu-bound@dark-crater/14',
            'act4.mouth@silent-chasm/1',
            'act4.lost-and-found@silent-chasm/20',
        ]);
    });

    for (const home of homes) {
        it(`${home.beat}: in the stairs' room on every seed, on a free tile`, () => {
            for (const seed of SEEDS) {
                const built = buildFloor(home.dungeonId, home.floor, seed);
                const { roomAt, exit, placement, party, tile } = place(built);
                const where = `${home.beat} seed ${seed}`;
                expect(exit, where).not.toBeNull();
                expect(isRoomIndex(roomAt(exit!)), where).toBe(true);
                expect(placement, where).toEqual(expect.objectContaining({ room: roomAt(exit!), stairsRoom: true }));
                expect(tile, where).not.toBeNull();
                expect(roomAt(tile!), where).toBe(placement!.room);
                expect(built.state.getStairLocations().some(s => s.x === tile!.x && s.y === tile!.y), where).toBe(false);
                const flags = built.tiles[tile!.x][tile!.y].spawn_or_visibility_flags;
                expect(flags.f_monster || flags.f_item || flags.f_trap || flags.f_stairs, where).toBe(false);
                if (placement!.spawnRoom) {
                    const ring = (at: { x: number; y: number }) => party.some(p => Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y)) <= 1);
                    // Inside the ring only when the room has no free tile
                    // outside it: `storyObjectTiles`' relaxed pool. Since
                    // generator 18 one floor here is such a room (spacial-rift
                    // 12F, seed 103956: spawn and stairs share a small room).
                    const claimed = new Set([...built.state.getStairLocations(), ...built.state.getShopTiles(), ...built.state.getShopDoorTiles()].map(at => `${at.x},${at.y}`));
                    const clearOfRing = storyObjectTiles(built.tiles, placement!.room, exit, { claimed }).some(at => !ring(at));
                    expect(ring(tile!) && clearOfRing, `${where}: inside the party's ring with a tile clear of it`).toBe(false);
                }
            }
        });
    }

    it('meets both gaps the old pick had: stairs in the spawn room, and a hidden staircase listed first', () => {
        let shared = 0;
        let hiddenFirst = 0;
        for (const home of homes) {
            for (const seed of SEEDS) {
                const built = buildFloor(home.dungeonId, home.floor, seed);
                const { placement, exit } = place(built);
                if (placement?.spawnRoom) shared++;
                const first = built.state.getStairLocations()[0];
                if (first && exit && (first.x !== exit.x || first.y !== exit.y)) {
                    expect(first.hidden).toBe(true);
                    hiddenFirst++;
                }
            }
        }
        // The sweep has to reach both cases, or the assertions above prove nothing about them
        expect(shared).toBeGreaterThan(0);
        expect(hiddenFirst).toBeGreaterThan(0);
    });
});
