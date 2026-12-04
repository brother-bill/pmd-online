import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { HALLWAY_ROOM_INDEX, breakWall, canBreakWall, cellsAround } from './wall-break';

/** Rock around a room, a corridor, a key door (U) and a boss-room wall (X). */
const MAP = [
    '#########',
    '#rrr#...#',
    '#rrrU##.#',
    '#rrrX##.#',
    '#########',
];

describe('canBreakWall', () => {
    it('is true for an interior wall', () => {
        const tiles = tilesFromRows(MAP);
        expect(canBreakWall(tiles, { x: 4, y: 1 })).toBe(true);
        expect(canBreakWall(tiles, { x: 5, y: 2 })).toBe(true);
    });

    it('refuses what is not a wall: floor and secondary terrain', () => {
        const tiles = tilesFromRows(['#####', '#.~r#', '#####']);
        expect(canBreakWall(tiles, { x: 1, y: 1 })).toBe(false);
        expect(canBreakWall(tiles, { x: 2, y: 1 })).toBe(false);
        expect(canBreakWall(tiles, { x: 3, y: 1 })).toBe(false);
    });

    it('refuses an unbreakable wall and an impassable one', () => {
        const tiles = tilesFromRows(MAP);
        expect(canBreakWall(tiles, { x: 4, y: 2 })).toBe(false);
        expect(canBreakWall(tiles, { x: 4, y: 3 })).toBe(false);
    });

    it('refuses the map border on all four sides, flagged or not, and anything off the map', () => {
        const tiles = tilesFromRows(MAP);
        const maxX = tiles.length - 1;
        const maxY = tiles[0].length - 1;
        for (const at of [
            { x: 0, y: 2 },
            { x: maxX, y: 2 },
            { x: 3, y: 0 },
            { x: 3, y: maxY },
            { x: 0, y: 0 },
            { x: maxX, y: maxY },
            { x: -1, y: 2 },
            { x: 3, y: maxY + 1 },
        ]) {
            expect(canBreakWall(tiles, at), `${at.x},${at.y}`).toBe(false);
        }
    });
});

describe('breakWall', () => {
    it('turns the wall into hallway ground and clears the wall-only flags', () => {
        const tiles = tilesFromRows(MAP);
        const tile = tiles[5][2];
        tile.terrain_flags.f_corner_cuttable = true;
        tile.room_index = 3;

        breakWall(tiles, { x: 5, y: 2 });

        expect(tile.terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(tile.room_index).toBe(HALLWAY_ROOM_INDEX);
        expect(tile.terrain_flags.f_corner_cuttable).toBe(false);
        expect(tile.terrain_flags.f_impassable_wall).toBe(false);
        expect(tile.terrain_flags.f_unbreakable).toBe(false);
        expect(tile.terrain_flags.f_key_door).toBe(false);
    });

    it('returns the 3x3 around the broken cell, and touches only that cell', () => {
        const tiles = tilesFromRows(MAP);
        const before = tilesFromRows(MAP);

        const affected = breakWall(tiles, { x: 5, y: 2 });

        expect(affected).toEqual(cellsAround(tiles, { x: 5, y: 2 }));
        expect(new Set(affected.map(c => `${c.x},${c.y}`))).toEqual(
            new Set(['4,1', '4,2', '4,3', '5,1', '5,2', '5,3', '6,1', '6,2', '6,3']),
        );
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[0].length; y++) {
                if (x === 5 && y === 2) continue;
                expect(tiles[x][y], `${x},${y}`).toEqual(before[x][y]);
            }
        }
    });

    it('is idempotent: a second call returns [] and changes nothing', () => {
        const tiles = tilesFromRows(MAP);
        expect(breakWall(tiles, { x: 5, y: 2 })).toHaveLength(9);
        const once = structuredClone(tiles);
        expect(breakWall(tiles, { x: 5, y: 2 })).toEqual([]);
        expect(tiles).toEqual(once);
    });

    it('refuses unbreakable, impassable and border walls with [] and leaves them walls', () => {
        const tiles = tilesFromRows(MAP);
        for (const at of [{ x: 4, y: 2 }, { x: 4, y: 3 }, { x: 0, y: 1 }, { x: 4, y: 0 }]) {
            expect(breakWall(tiles, at), `${at.x},${at.y}`).toEqual([]);
            expect(tiles[at.x][at.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
        }
    });
});

describe('cellsAround', () => {
    it('clips the 3x3 to the map', () => {
        const tiles = tilesFromRows(MAP);
        expect(cellsAround(tiles, { x: 0, y: 0 })).toEqual([
            { x: 0, y: 0 },
            { x: 0, y: 1 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
        ]);
    });
});
