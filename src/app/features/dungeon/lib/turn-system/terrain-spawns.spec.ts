import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { EnemySpawner } from './enemy-spawner';
import { canEnterTile, traversalFor } from './terrain-traversal';
import { canSpawnOnSecondary } from '../../config/secondary-terrain.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import { getPMDSpecies } from '../../../../shared/lib/pokemon-data';

/**
 * Enemy spawns respect terrain (doc 30 §1.3): Water types live in the
 * water, nothing lives in lava unless it is a Fire type, and the tile
 * selection that puts them there draws no rng so every peer's floor is
 * populated identically.
 */

/**
 * A 20×7 floor: a room band along y=2..4 with a vertical river at x=10 and
 * a lake of secondary terrain in the wall rock at x=17..18 that touches
 * nothing walkable.
 */
function riverFloor(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 20; x++) {
        tiles[x] = [];
        for (let y = 0; y < 7; y++) {
            const tile = new Tile();
            const inRoom = y >= 2 && y <= 4 && x >= 1 && x <= 14;
            tile.terrain_flags.terrain_type = inRoom
                ? TerrainType.TERRAIN_NORMAL
                : TerrainType.TERRAIN_WALL;
            tile.room_index = inRoom ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    // The river cuts the room: three shoreline tiles inside it
    for (let y = 0; y < 7; y++) {
        tiles[10][y].terrain_flags.terrain_type = TerrainType.TERRAIN_SECONDARY;
        tiles[10][y].room_index = 0xff;
    }
    // A lake out in the rock — secondary, but nothing walkable touches it
    for (const x of [17, 18]) {
        for (const y of [1, 2]) {
            tiles[x][y].terrain_flags.terrain_type = TerrainType.TERRAIN_SECONDARY;
        }
    }
    // Generator-flagged ground spawns
    for (const x of [2, 4, 6, 8, 12, 13]) {
        tiles[x][3].spawn_or_visibility_flags.f_monster = true;
    }
    return tiles;
}

describe('secondary-terrain spawn tiles', () => {
    it('only offers water a walkable tile actually touches', () => {
        const shoreline = EnemySpawner.getSecondarySpawnLocations(riverFloor());
        // The river's three in-room tiles (y=2..4); the rock lake is skipped
        expect(shoreline).toEqual([
            { x: 10, y: 2 },
            { x: 10, y: 3 },
            { x: 10, y: 4 },
        ]);
    });

    it('gives secondary terrain its share of the floor and no more', () => {
        const tiles = riverFloor();
        const cap = BALANCE.maxEnemiesPerFloor;
        const selected = EnemySpawner.selectSpawnTiles(tiles, 'water', cap);
        expect(selected).toHaveLength(cap);
        const wet = selected.filter(t => t.secondary);
        expect(wet).toHaveLength(Math.floor(cap * BALANCE.secondaryTerrainSpawnShare));
        for (const tile of wet) {
            expect(tiles[tile.x][tile.y].terrain_flags.terrain_type).toBe(
                TerrainType.TERRAIN_SECONDARY,
            );
        }
        for (const tile of selected.filter(t => !t.secondary)) {
            expect(tiles[tile.x][tile.y].spawn_or_visibility_flags.f_monster).toBe(true);
        }
    });

    it('a dungeon without a declared terrain kind spawns only on ground', () => {
        const selected = EnemySpawner.selectSpawnTiles(riverFloor(), undefined, 4);
        expect(selected.every(t => !t.secondary)).toBe(true);
    });

    it('is deterministic — the selection draws no rng (MP-safe)', () => {
        const tiles = riverFloor();
        const a = EnemySpawner.selectSpawnTiles(tiles, 'water', 8);
        const b = EnemySpawner.selectSpawnTiles(tiles, 'water', 8);
        expect(a).toEqual(b);
    });

    it('never offers more water tiles than the shoreline has', () => {
        // cap 40 × 0.25 = 10 wanted, 3 available
        const selected = EnemySpawner.selectSpawnTiles(riverFloor(), 'water', 40);
        expect(selected.filter(t => t.secondary)).toHaveLength(3);
    });
});

describe('who may be spawned on secondary terrain', () => {
    const eligible = (species: string, kind: 'water' | 'lava' | 'chasm') => {
        const data = getPMDSpecies(species)!;
        return canSpawnOnSecondary(
            traversalFor(data.types, Object.values(data.abilities)),
            kind,
        );
    };

    it('water holds Water types, fliers and Ghosts', () => {
        expect(eligible('Magikarp', 'water')).toBe(true);
        expect(eligible('Piplup', 'water')).toBe(true);
        expect(eligible('Pidgey', 'water')).toBe(true);
        expect(eligible('Shuppet', 'water')).toBe(true); // Ghost
        expect(eligible('Bidoof', 'water')).toBe(false);
        expect(eligible('Charmander', 'water')).toBe(false);
    });

    it('lava holds Fire types and NOTHING else — crossing it is not living in it', () => {
        expect(eligible('Charmander', 'lava')).toBe(true);
        expect(eligible('Slugma', 'lava')).toBe(true);
        // A Flying type or a Ghost can walk across lava (and be burned for
        // it); neither is spawned standing in it.
        expect(eligible('Pidgey', 'lava')).toBe(false);
        expect(eligible('Shuppet', 'lava')).toBe(false);
        expect(eligible('Piplup', 'lava')).toBe(false);
        expect(eligible('Bidoof', 'lava')).toBe(false);
    });

    it('a chasm holds whatever flies over it, and every Ghost', () => {
        expect(eligible('Pidgey', 'chasm')).toBe(true);
        expect(eligible('Bronzor', 'chasm')).toBe(true); // Levitate
        expect(eligible('Magikarp', 'chasm')).toBe(false);
        expect(eligible('Charmander', 'chasm')).toBe(false);
        // Owner 2026-12-20, #7048 (c): a Ghost crosses on its type alone,
        // as Explorers of Sky's intangible mobility does. Shuppet has no
        // Levitate (Gastly has, so it would pass either way).
        expect(eligible('Shuppet', 'chasm')).toBe(true);
        expect(eligible('Gastly', 'chasm')).toBe(true);
    });
});

describe('the AI walks the same rules (isWalkableFor)', () => {
    // The enemy AI routes movement through `context.isWalkableFor`, which is
    // `canEnterTile(tile.type, traversalOf(stats), kind)` in the engine.
    // Asserted against real dex data rather than assumed.
    const dma = { wall: 0, secondary: 1, floor: 2 };

    it('a Water type may path into water, a Normal type may not', () => {
        const magikarp = createEntityStats('Magikarp', 10).traversal!;
        const bidoof = createEntityStats('Bidoof', 10).traversal!;
        expect(canEnterTile(dma.secondary, magikarp, 'water')).toBe(true);
        expect(canEnterTile(dma.secondary, bidoof, 'water')).toBe(false);
        expect(canEnterTile(dma.floor, bidoof, 'water')).toBe(true);
    });

    it('a chasm stops everything that is neither airborne nor a Ghost', () => {
        const shuppet = createEntityStats('Shuppet', 10).traversal!; // Ghost, no Levitate
        const pidgey = createEntityStats('Pidgey', 10).traversal!;
        const bronzor = createEntityStats('Bronzor', 10).traversal!;
        const bidoof = createEntityStats('Bidoof', 10).traversal!;
        expect(canEnterTile(dma.secondary, shuppet, 'chasm')).toBe(true);
        expect(canEnterTile(dma.secondary, pidgey, 'chasm')).toBe(true);
        expect(canEnterTile(dma.secondary, bronzor, 'chasm')).toBe(true);
        expect(canEnterTile(dma.secondary, bidoof, 'chasm')).toBe(false);
        // …and a Ghost still phases through the walls beside it
        expect(canEnterTile(dma.wall, shuppet, 'chasm')).toBe(true);
    });

    it('lava is crossable by Fire/airborne/Ghost — the burn is a separate rule', () => {
        const charmander = createEntityStats('Charmander', 10).traversal!;
        const pidgey = createEntityStats('Pidgey', 10).traversal!;
        const bidoof = createEntityStats('Bidoof', 10).traversal!;
        expect(canEnterTile(dma.secondary, charmander, 'lava')).toBe(true);
        expect(canEnterTile(dma.secondary, pidgey, 'lava')).toBe(true);
        expect(canEnterTile(dma.secondary, bidoof, 'lava')).toBe(false);
    });
});
