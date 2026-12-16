import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonGenerator, floorGenerationProps } from '../dungeon-generator/dungeon-generator';
import { groundRegion, isGroundTile, type GridPoint } from '../dungeon-generator/floor-reachability';
import { pickMissionTile, type MissionTileFloor } from './mission-tile';

/**
 * A floor's job is staged only on ground the team can walk to from the
 * stairs (Discord #chat 2026-12-05: a rescue's fallen Pokémon lay across a
 * chasm nobody but a Ghost could cross).
 */

/**
 * 56x32 of wall with one room: plain ground on its left third, a chasm
 * band in the middle, plain ground again on the right. The stairs are on
 * the left, so the right bank is ground nobody walks to.
 */
function riverFloor(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 56; x++) {
        tiles[x] = [];
        for (let y = 0; y < 32; y++) {
            const tile = new Tile();
            const inRoom = x >= 4 && x < 52 && y >= 4 && y < 28;
            tile.terrain_flags.terrain_type = !inRoom
                ? TerrainType.TERRAIN_WALL
                : x >= 20 && x < 24
                  ? TerrainType.TERRAIN_CHASM
                  : TerrainType.TERRAIN_NORMAL;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

const STAIRS = { x: 5, y: 5 };
const FAR_BANK = (p: GridPoint) => p.x >= 24;

function floorOf(tiles: Tile[][], stairs: MissionTileFloor['stairs']): MissionTileFloor {
    return { tiles, anchor: { x: 0, y: 0 }, stairs, tileState: () => undefined };
}

function picks(floor: MissionTileFloor, times: number): GridPoint[] {
    seedGameplayRng(7);
    const out: GridPoint[] = [];
    for (let i = 0; i < times; i++) {
        const at = pickMissionTile(floor);
        expect(at).not.toBeNull();
        out.push(at!);
    }
    return out;
}

describe('pickMissionTile', () => {
    it('never stages a job across a chasm from the stairs', () => {
        const tiles = riverFloor();
        const landed = picks(floorOf(tiles, [STAIRS]), 300);
        for (const at of landed) {
            expect(FAR_BANK(at), `${at.x},${at.y}`).toBe(false);
            expect(isGroundTile(tiles, at.x, at.y)).toBe(true);
        }
    });

    it('a floor with no stairs keeps the old rule: either bank', () => {
        const landed = picks(floorOf(riverFloor(), []), 300);
        expect(landed.some(FAR_BANK)).toBe(true);
    });

    it('floods from the open stairs before a hidden one', () => {
        // The real stairs on the far bank, the hidden ones on the near: the
        // job goes where the stairs everyone is walking to are.
        const floor = floorOf(riverFloor(), [
            { ...STAIRS, hidden: true },
            { x: 40, y: 10 },
        ]);
        expect(picks(floor, 100).every(FAR_BANK)).toBe(true);
    });

    it('keeps away from the spawn and off what already stands on a tile', () => {
        const tiles = riverFloor();
        const taken = new Set<string>();
        const floor: MissionTileFloor = {
            ...floorOf(tiles, [STAIRS]),
            anchor: { x: 10, y: 10 },
            tileState: (x, y) => (taken.has(`${x},${y}`) ? { hasItem: true } : undefined),
            reserved: new Set(['6,6']),
        };
        seedGameplayRng(3);
        for (let i = 0; i < 100; i++) {
            const at = pickMissionTile(floor)!;
            expect(Math.abs(at.x - 10) + Math.abs(at.y - 10)).toBeGreaterThanOrEqual(8);
            expect(`${at.x},${at.y}`).not.toBe('6,6');
            expect(taken.has(`${at.x},${at.y}`)).toBe(false);
            taken.add(`${at.x},${at.y}`);
        }
    });

    it('on a real floor (DL 1 seed 48, 4 ground tiles walled off) stays out of the pocket', () => {
        const { result } = DungeonGenerator.generateReachableFloor({
            // Seed 210 had an 11-tile pocket until generator 18, whose own
            // stairs check rebuilt that layout.
            seed: 48,
            floorProperties: floorGenerationProps(1),
        });
        const step = result.generationSteps[result.generationSteps.length - 1];
        const tiles = step.dungeon_data.list_tiles;
        const info = step.dungeon_generation_info;
        const stairs = { x: info.stairs_spawn_x, y: info.stairs_spawn_y };
        const walkable = groundRegion(tiles.length, (x, y) => isGroundTile(tiles, x, y), [stairs]);
        let pocket = 0;
        for (let x = 0; x < tiles.length; x++) {
            for (let y = 0; y < tiles[x].length; y++) {
                if (isGroundTile(tiles, x, y) && !walkable.has(x, y)) pocket++;
            }
        }
        expect(pocket).toBe(4);
        for (const at of picks(floorOf(tiles, [stairs]), 300)) {
            expect(walkable.has(at.x, at.y), `${at.x},${at.y}`).toBe(true);
        }
    });

    it('the same stream picks the same tiles, so every peer staging the floor lands alike', () => {
        const floor = floorOf(riverFloor(), [STAIRS]);
        seedGameplayRng(11);
        const first = [pickMissionTile(floor), pickMissionTile(floor), pickMissionTile(floor)];
        seedGameplayRng(11);
        const second = [pickMissionTile(floor), pickMissionTile(floor), pickMissionTile(floor)];
        expect(second).toEqual(first);
    });
});
