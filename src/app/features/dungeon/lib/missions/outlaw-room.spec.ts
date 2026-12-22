import { BALANCE } from '../../../../shared/config/balance.config';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonGenerator } from '../dungeon-generator/dungeon-generator';
import { groundRegion, isGroundTile, type GridPoint } from '../dungeon-generator/floor-reachability';
import { pickMissionTile, type MissionTileState } from './mission-tile';
import { outlawRoom, type OutlawRoomFloor } from './outlaw-room';

/**
 * The room a monster house outlaw waits in (#7152). A hand-drawn floor of
 * three rooms on one corridor (row 5), 6x5 each, plus a sweep of generated
 * floors at the end. What the scene does with the answer is
 * `scenes/outlaw-house.spec.ts`.
 */
const ROOMS = [{ x: 2 }, { x: 14 }, { x: 26 }];
const [START, MIDDLE, FAR] = [0, 1, 2];
const CORRIDOR_ROW = 5;
const ANCHOR = { x: 3, y: 4 };
const STAIRS = { x: 31, y: 7 };

function threeRooms(rooms = ROOMS): Tile[][] {
    const tiles = Array.from({ length: 36 }, () => Array.from({ length: 12 }, () => {
        const tile = new Tile();
        tile.terrain_flags.terrain_type = TerrainType.TERRAIN_WALL;
        return tile;
    }));
    const floor = (x: number, y: number, room: number) => {
        tiles[x][y].terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        tiles[x][y].room_index = room;
    };
    for (let x = rooms[0].x; x < 32; x++) floor(x, CORRIDOR_ROW, 0xff);
    rooms.forEach((room, index) => {
        for (let x = room.x; x < room.x + 6; x++) for (let y = 3; y < 8; y++) floor(x, y, index);
    });
    return tiles;
}

function floorOf(over: Partial<OutlawRoomFloor> = {}, states: Record<string, MissionTileState> = {}): OutlawRoomFloor {
    const all: Record<string, MissionTileState> = { [`${STAIRS.x},${STAIRS.y}`]: { hasStairs: true }, ...states };
    return {
        tiles: threeRooms(),
        drawn: { x: 16, y: 4 },
        anchor: ANCHOR,
        stairs: [STAIRS],
        house: [],
        tileState: (x, y) => all[`${x},${y}`],
        ...over,
    };
}

const roomsOf = (tiles: Tile[][], points: GridPoint[]) => [...new Set(points.map(p => tiles[p.x][p.y].room_index))];
function mark(tiles: Tile[][], room: number, flag: 'f_in_kecleon_shop'): void {
    for (const column of tiles) for (const tile of column) if (tile.room_index === room) tile.terrain_flags[flag] = true;
}

describe('outlawRoom', () => {
    it("takes the drawn tile's whole room, and leaves the outlaw on that tile", () => {
        const floor = floorOf();
        const room = outlawRoom(floor)!;
        expect(room.at).toEqual({ x: 16, y: 4 });
        expect(roomsOf(floor.tiles, room.tiles)).toEqual([MIDDLE]);
        expect(room.tiles).toHaveLength(30);
    });

    it('a tile drawn in a hallway takes the nearest room', () => {
        // The corridor between the middle room (ends at 19) and the far one (starts at 26)
        const nearFar = floorOf({ drawn: { x: 24, y: CORRIDOR_ROW } });
        expect(outlawRoom(nearFar)!.at).toEqual({ x: 26, y: CORRIDOR_ROW });
        expect(roomsOf(nearFar.tiles, outlawRoom(nearFar)!.tiles)).toEqual([FAR]);
        const nearMiddle = floorOf({ drawn: { x: 21, y: CORRIDOR_ROW } });
        expect(outlawRoom(nearMiddle)!.at).toEqual({ x: 19, y: CORRIDOR_ROW });
    });

    it('breaks a tie the same way every time: the first tile of an x, then y scan', () => {
        const rooms = [{ x: 2 }, { x: 14 }, { x: 25 }];
        // Three steps from 19 (the middle room) and three from 25 (the far one)
        const floor = floorOf({ tiles: threeRooms(rooms), drawn: { x: 22, y: CORRIDOR_ROW } });
        expect(outlawRoom(floor)!.at).toEqual({ x: 19, y: CORRIDOR_ROW });
    });

    it("never the leader's starting room: a tile drawn there takes the nearest other", () => {
        const floor = floorOf({ drawn: { x: 6, y: 6 } });
        const room = outlawRoom(floor)!;
        expect(roomsOf(floor.tiles, room.tiles)).toEqual([MIDDLE]);
        expect(room.at).toEqual({ x: 14, y: 6 });
        // The nearest room to a hallway tile can be the starting one too
        const hall = floorOf({ drawn: { x: 9, y: CORRIDOR_ROW } });
        expect(roomsOf(hall.tiles, outlawRoom(hall)!.tiles)).toEqual([MIDDLE]);
    });

    it('a leader who starts in a hallway bars no room', () => {
        const floor = floorOf({ anchor: { x: 10, y: CORRIDOR_ROW }, drawn: { x: 3, y: 3 } });
        expect(roomsOf(floor.tiles, outlawRoom(floor)!.tiles)).toEqual([START]);
    });

    it('never a Kecleon shop room, drawn in it or nearest to it', () => {
        for (const drawn of [{ x: 16, y: 4 }, { x: 21, y: CORRIDOR_ROW }]) {
            const floor = floorOf({ drawn });
            mark(floor.tiles, MIDDLE, 'f_in_kecleon_shop');
            expect(roomsOf(floor.tiles, outlawRoom(floor)!.tiles)).toEqual([FAR]);
        }
        // One carpet tile makes the whole room the shop's.
        const carpet = floorOf();
        carpet.tiles[18][6].terrain_flags.f_in_kecleon_shop = true;
        expect(roomsOf(carpet.tiles, outlawRoom(carpet)!.tiles)).toEqual([FAR]);
    });

    it("puts the outlaw in the floor's own Monster House, wherever the tile was drawn", () => {
        const house = [{ x: 27, y: 4 }, { x: 28, y: 4 }, { x: 27, y: 5 }, { x: 28, y: 5 }];
        const outside = outlawRoom(floorOf({ house }))!;
        expect(outside).toEqual({ at: { x: 27, y: 4 }, tiles: house });
        const inside = outlawRoom(floorOf({ house, drawn: { x: 28, y: 5 } }))!;
        expect(inside.at).toEqual({ x: 28, y: 5 });
    });

    it('no room fits: only the starting one, only shops, or none with space for the gang', () => {
        const lone = threeRooms();
        for (const column of lone) for (const tile of column) if (tile.room_index !== START) tile.room_index = 0xff;
        expect(outlawRoom(floorOf({ tiles: lone }))).toBeNull();

        const shops = threeRooms();
        mark(shops, MIDDLE, 'f_in_kecleon_shop');
        mark(shops, FAR, 'f_in_kecleon_shop');
        expect(outlawRoom(floorOf({ tiles: shops }))).toBeNull();

        const cut = (keep: number) => {
            const tiles = threeRooms();
            let left = keep;
            for (const column of tiles) {
                for (const tile of column) {
                    if (tile.room_index === FAR || (tile.room_index === MIDDLE && left-- <= 0)) tile.room_index = 0xff;
                }
            }
            return outlawRoom(floorOf({ tiles, drawn: { x: 14, y: 3 } }));
        };
        expect(cut(BALANCE.monsterHouseWaveSize)).toBeNull();
        expect(cut(BALANCE.monsterHouseWaveSize + 1)?.tiles).toHaveLength(BALANCE.monsterHouseWaveSize + 1);
    });

    it('moved to another tile, it stands clear of stairs, items, traps, clients and wild spawns', () => {
        const drawn = { x: 24, y: CORRIDOR_ROW };
        const floor = floorOf({ drawn }, {
            '26,5': { hasItem: true }, '26,4': { hasTrap: true }, '26,6': { hasMissionClient: true }, '27,5': { hasStairs: true },
        });
        floor.tiles[26][3].spawn_or_visibility_flags.f_monster = true;
        floor.tiles[26][7].spawn_or_visibility_flags.f_monster = true;
        expect(outlawRoom(floor)!.at).toEqual({ x: 27, y: 4 });
    });

    it('a second outlaw does not take the first one\'s tile', () => {
        expect(outlawRoom(floorOf({ taken: new Set(['16,4']) }))!.at).toEqual({ x: 15, y: 4 });
    });

    it('counts only ground the team can walk to: a room across a chasm is not one', () => {
        const floor = floorOf({ drawn: { x: 21, y: CORRIDOR_ROW }, stairs: [{ x: 3, y: 7 }] });
        floor.tiles[22][CORRIDOR_ROW].terrain_flags.terrain_type = TerrainType.TERRAIN_CHASM;
        for (let y = 3; y < 8; y++) floor.tiles[14][y].terrain_flags.terrain_type = TerrainType.TERRAIN_CHASM;
        expect(outlawRoom(floor)).toBeNull();
    });

    it('on generated floors: one whole room, none of the barred ones, and the same answer twice', () => {
        let staged = 0;
        for (let seed = 1; seed <= 40; seed++) {
            const { result } = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed, dungeonLevel: 12 });
            const step = result.generationSteps[result.generationSteps.length - 1];
            const tiles = step.dungeon_data.list_tiles;
            const info = step.dungeon_generation_info;
            const anchor = { x: info.player_spawn_x, y: info.player_spawn_y };
            const stairs = [{ x: info.stairs_spawn_x, y: info.stairs_spawn_y }];
            const tileState = (x: number, y: number): MissionTileState => {
                const flags = tiles[x][y].spawn_or_visibility_flags;
                return { hasStairs: flags.f_stairs, hasItem: flags.f_item, hasTrap: flags.f_trap };
            };
            seedGameplayRng(seed);
            const drawn = pickMissionTile({ tiles, anchor, stairs, tileState });
            if (!drawn) continue;
            const floor = { tiles, drawn, anchor, stairs, house: [], tileState };
            const room = outlawRoom(floor);
            expect(outlawRoom(floor)).toEqual(room);
            if (!room) continue;
            staged++;
            const [index, ...others] = roomsOf(tiles, room.tiles);
            expect(others, `seed ${seed}`).toEqual([]);
            expect(index).not.toBe(0xff);
            expect(index).not.toBe(tiles[anchor.x][anchor.y].room_index);
            expect(room.tiles.some(p => tiles[p.x][p.y].terrain_flags.f_in_kecleon_shop)).toBe(false);
            expect(room.tiles).toContainEqual(room.at);
            const walk = groundRegion(tiles.length, (x, y) => isGroundTile(tiles, x, y), [anchor]);
            expect(walk.has(room.at.x, room.at.y), `seed ${seed}`).toBe(true);
        }
        expect(staged).toBeGreaterThan(30);
    });
});
