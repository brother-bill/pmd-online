import { DungeonGenerator, floorGenerationProps } from './dungeon-generator';
import { FloorLayout } from '../../dungeon-mystery';
import type { Tile } from '../../dungeon-mystery';

/**
 * Early-dungeon floor sizing (doc 02): low-DL runs use the small layout
 * with fewer rooms so first dungeons aren't a hike across a full grid.
 */

function walkableTiles(tiles: Tile[][]): number {
    let count = 0;
    for (const column of tiles) {
        for (const tile of column) {
            if (tile.terrain_flags.terrain_type !== 0) count++;
        }
    }
    return count;
}

function generateWalkableCount(seed: number, dl?: number): number {
    const result = DungeonGenerator.generateDungeonSync({
        storeAllSteps: false,
        seed,
        ...(dl !== undefined ? { floorProperties: floorGenerationProps(dl) } : {}),
    });
    const last = result.generationSteps[result.generationSteps.length - 1];
    return walkableTiles(last.dungeon_data.list_tiles);
}

describe('floorGenerationProps', () => {
    it('scales layout tiers with dungeon level', () => {
        expect(floorGenerationProps(3).layout).toBe(FloorLayout.LAYOUT_SMALL);
        expect(floorGenerationProps(5).layout).toBe(FloorLayout.LAYOUT_SMALL);
        expect(floorGenerationProps(10).layout).toBe(FloorLayout.LAYOUT_MEDIUM);
        expect(floorGenerationProps(20)).toEqual({}); // full-size default
    });

    it('generates a genuinely smaller floor for early dungeon levels', () => {
        // Averaged over a few seeds — generation randomizes grid rows/rooms
        const seeds = [11, 42, 1337];
        let small = 0;
        let large = 0;
        for (const seed of seeds) {
            small += generateWalkableCount(seed, 3); // tiny-woods tier
            large += generateWalkableCount(seed); // free-roam default
        }
        // The small layout clamps the grid to 4×2-3 cells; expect a clear
        // reduction, not a marginal one
        expect(small).toBeLessThan(large * 0.7);
    });
});
