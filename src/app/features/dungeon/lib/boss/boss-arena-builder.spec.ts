import { arenaFloorRect, arenaSlotsAround, buildBossArena } from './boss-arena-builder';
import { TerrainType } from '../../../../shared/lib/floor-generator';

describe('buildBossArena', () => {
    it('builds a single walled room with no stairs, items, or traps', () => {
        const arena = buildBossArena(1);

        let floorTiles = 0;
        for (const column of arena.tiles) {
            for (const tile of column) {
                if (tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL) {
                    floorTiles++;
                    expect(tile.room_index).toBe(0);
                } else {
                    expect(tile.terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
                }
                expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_trap).toBe(false);
            }
        }
        expect(floorTiles).toBeGreaterThan(50);

        // Border is fully walled
        const width = arena.tiles.length;
        const height = arena.tiles[0].length;
        for (let x = 0; x < width; x++) {
            expect(arena.tiles[x][0].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
            expect(arena.tiles[x][height - 1].terrain_flags.terrain_type).toBe(
                TerrainType.TERRAIN_WALL,
            );
        }
    });

    it('spawns the player on floor at the south, boss at the north', () => {
        const arena = buildBossArena(1);
        const at = (p: { x: number; y: number }) =>
            arena.tiles[p.x][p.y].terrain_flags.terrain_type;

        expect(at(arena.playerSpawn)).toBe(TerrainType.TERRAIN_NORMAL);
        expect(arena.bossSpawns).toHaveLength(1);
        expect(at(arena.bossSpawns[0])).toBe(TerrainType.TERRAIN_NORMAL);
        expect(arena.bossSpawns[0].y).toBeLessThan(arena.playerSpawn.y);
    });

    // A party walks into a boss fight together; one tile for all of them is
    // what made the grid start displacing people around the room.
    describe('partySpawns', () => {
        it('starts at playerSpawn so a solo entry is unchanged', () => {
            const arena = buildBossArena(1);
            expect(arena.partySpawns[0]).toEqual(arena.playerSpawn);
        });

        it('covers a full party (self + 7) with distinct walkable tiles', () => {
            const arena = buildBossArena(1);
            expect(arena.partySpawns.length).toBeGreaterThanOrEqual(4);
            expect(arena.partySpawns).toHaveLength(8);
            const keys = new Set(arena.partySpawns.map(p => `${p.x},${p.y}`));
            expect(keys.size).toBe(arena.partySpawns.length);
            for (const pos of arena.partySpawns) {
                expect(
                    arena.tiles[pos.x][pos.y].terrain_flags.terrain_type,
                    JSON.stringify(pos),
                ).toBe(TerrainType.TERRAIN_NORMAL);
            }
        });

        it('is the same list on every client (geometry only, no RNG)', () => {
            expect(buildBossArena(1).partySpawns).toEqual(buildBossArena(1).partySpawns);
            expect(buildBossArena(4).partySpawns).toEqual(buildBossArena(1).partySpawns);
        });

        it('keeps the party clear of the boss line', () => {
            const arena = buildBossArena(4);
            const bossY = Math.min(...arena.bossSpawns.map(p => p.y));
            for (const pos of arena.partySpawns) expect(pos.y).toBeGreaterThan(bossY);
        });
    });

    describe('arenaSlotsAround', () => {
        it('re-anchors the formation, keeping every slot offset', () => {
            const arena = buildBossArena(1);
            const anchor = { x: arena.playerSpawn.x, y: arena.playerSpawn.y - 4 };
            const moved = arenaSlotsAround(arena, anchor);
            expect(moved[0]).toEqual(anchor);
            expect(moved).toHaveLength(arena.partySpawns.length);
            moved.forEach((pos, i) => {
                expect(pos.x - anchor.x).toBe(arena.partySpawns[i].x - arena.playerSpawn.x);
                expect(pos.y - anchor.y).toBe(arena.partySpawns[i].y - arena.playerSpawn.y);
            });
            // The cutscene anchor is mid-room, so the whole fan is on floor
            for (const pos of moved) {
                expect(arena.tiles[pos.x][pos.y].terrain_flags.terrain_type).toBe(
                    TerrainType.TERRAIN_NORMAL,
                );
            }
        });
    });

    it('spreads swarm bosses without overlaps (Bidoof ×4)', () => {
        const arena = buildBossArena(4);
        expect(arena.bossSpawns).toHaveLength(4);
        const keys = new Set(arena.bossSpawns.map(p => `${p.x},${p.y}`));
        expect(keys.size).toBe(4);
        for (const spawn of arena.bossSpawns) {
            expect(arena.tiles[spawn.x][spawn.y].terrain_flags.terrain_type).toBe(
                TerrainType.TERRAIN_NORMAL,
            );
        }
    });
});

describe('arenaFloorRect', () => {
    it('is the arena grid in world px: the map an unpainted boss scene keeps its camera on', () => {
        expect(arenaFloorRect(buildBossArena(1))).toEqual({ x: 0, y: 0, width: 21 * 24, height: 17 * 24 });
        expect(arenaFloorRect(undefined)).toBeNull();
        expect(arenaFloorRect({ tiles: [] })).toBeNull();
    });
});
