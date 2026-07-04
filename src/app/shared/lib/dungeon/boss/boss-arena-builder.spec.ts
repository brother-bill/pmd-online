import { buildBossArena } from './boss-arena-builder';
import { TerrainType } from '../../dungeon-mystery';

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
